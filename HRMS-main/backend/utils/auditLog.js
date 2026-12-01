const AuditLog = require('../models/AuditLog');

const recordAudit = async (req, data = {}) => {
  try {
    await AuditLog.create({
      actor: data.actor || req?.user?.userId || req?.userId || null,
      actorRole: data.actorRole || '',
      action: data.action || 'UNKNOWN',
      method: req?.method || data.method || '',
      path: req?.originalUrl || req?.path || data.path || '',
      statusCode: data.statusCode || 200,
      targetId: data.targetId || '',
      targetType: data.targetType || 'user',
      metadata: data.metadata || {},
      ip: req?.ip || req?.headers?.['x-forwarded-for']?.split(',')[0]?.trim() || '',
      userAgent: req?.headers?.['user-agent'] || '',
    });
  } catch (error) {
    console.error('[AuditLog] Failed to save event:', error.message);
  }
};

module.exports = { recordAudit };
