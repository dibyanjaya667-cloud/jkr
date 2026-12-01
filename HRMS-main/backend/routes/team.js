const express = require('express');
const auth = require('../middleware/auth');
const User = require('../models/User');

const router = express.Router();

const normalizeAttendance = (att) => {
  if (!att) return null;
  const obj = typeof att.toObject === 'function' ? att.toObject() : att;
  if (!obj.punchIn?.time) obj.punchIn = null;
  if (!obj.punchOut?.time) obj.punchOut = null;
  return obj;
};

const isSameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();

// Pick attendance that truly belongs to today (guards against stale punchIn/punchOut)
const pickTodayAttendance = (user, today) => {
  const list = Array.isArray(user?.attendance) ? user.attendance : [];
  const found = list.find((a) => {
    if (!a) return false;
    const hasIn = !!a?.punchIn?.time;
    const hasOut = !!a?.punchOut?.time;
    const inToday = hasIn ? isSameDay(a.punchIn.time, today) : false;
    const outToday = hasOut ? isSameDay(a.punchOut.time, today) : false;
    const dateToday = a?.date ? isSameDay(a.date, today) : false;

    if (hasIn || hasOut) return inToday || outToday;
    return dateToday;
  });
  return normalizeAttendance(found);
};

const toTeamUser = (user, today) => {
  if (!user) return null;
  return {
    _id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    employeeId: user.employeeId,
    department: user.department,
    designation: user.designation,
    profilePicUrl: user.profilePicUrl,
    reportsTo: user.reportsTo,
    todayAttendance: pickTodayAttendance(user, today),
  };
};

const getTodayAttendanceRange = () => {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start, end };
};

const findTeamUsers = async (filter, start, end) => {
  const users = await User.aggregate([
    { $match: filter },
    {
      $project: {
        name: 1,
        email: 1,
        role: 1,
        employeeId: 1,
        department: 1,
        designation: 1,
        profilePicUrl: 1,
        reportsTo: 1,
        attendance: {
          $filter: {
            input: { $ifNull: ['$attendance', []] },
            as: 'record',
            cond: {
              $or: [
                { $and: [{ $gte: ['$$record.date', start] }, { $lt: ['$$record.date', end] }] },
                { $and: [{ $gte: ['$$record.punchIn.time', start] }, { $lt: ['$$record.punchIn.time', end] }] },
                { $and: [{ $gte: ['$$record.punchOut.time', start] }, { $lt: ['$$record.punchOut.time', end] }] },
              ],
            },
          },
        },
      },
    },
  ]);
  await User.populate(users, {
    path: 'reportsTo',
    select: 'name email role employeeId profilePicUrl',
  });
  return users;
};

// My Team (employee-first): returns manager (supervisor), peers, and (for managers/hr/ceo) direct reports.
router.get('/my-team', auth, async (req, res) => {
  try {
    const { start: today, end: tomorrow } = getTodayAttendanceRange();
    const [currentUser] = await findTeamUsers({ _id: req.user.userId }, today, tomorrow);
    if (!currentUser) return res.status(404).json({ message: 'User not found' });

    // Manager/Supervisor (who current user reports to)
    let manager = null;
    if (currentUser.reportsTo) {
      [manager] = await findTeamUsers({ _id: currentUser.reportsTo._id || currentUser.reportsTo }, today, tomorrow);
    }

    // Peers (same manager)
    let peers = [];
    if (currentUser.reportsTo) {
      peers = await findTeamUsers({
        reportsTo: currentUser.reportsTo._id || currentUser.reportsTo,
        _id: { $ne: currentUser._id },
        isActive: true,
        role: { $ne: 'admin' },
      }, today, tomorrow);
    }

    // If current user is manager/hr/ceo: also show direct reports
    let directReports = [];
    if (['manager', 'hr', 'ceo', 'admin'].includes(currentUser.role)) {
      directReports = await findTeamUsers({ reportsTo: currentUser._id, isActive: true }, today, tomorrow);
    }

    res.json({
      currentUser: toTeamUser(currentUser, today),
      manager: toTeamUser(manager, today),
      peers: Array.isArray(peers) ? peers.map((u) => toTeamUser(u, today)) : [],
      directReports: Array.isArray(directReports) ? directReports.map((u) => toTeamUser(u, today)) : [],
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;
