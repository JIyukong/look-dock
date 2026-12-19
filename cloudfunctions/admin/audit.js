'use strict';

const { pick } = require('./views');

const DIFF_FIELDS = [
  'status', 'visible', 'priceFen', 'minOrder', 'stock', 'incoming', 'eta',
  'launchDate', 'name', 'brand', 'category', 'cover', 'images', 'role',
  'nextFollowUpAt', 'assigneeAdminId'
];

function safeDiff(before, after, fields) {
  const allowed = fields || DIFF_FIELDS;
  return {
    before: pick(before || {}, allowed),
    after: pick(after || {}, allowed)
  };
}

async function writeAudit(db, entry) {
  await db.collection('admin_audit_logs').add({
    data: {
      actorId: entry.actorId,
      actorName: entry.actorName,
      action: entry.action,
      targetType: entry.targetType,
      targetId: String(entry.targetId || ''),
      result: entry.result || 'success',
      requestId: entry.requestId,
      diff: entry.diff || null,
      reasonCode: entry.reasonCode || '',
      createdAt: entry.now || new Date()
    }
  });
}

module.exports = { safeDiff, writeAudit };
