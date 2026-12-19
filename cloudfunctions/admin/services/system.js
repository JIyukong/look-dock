'use strict';

const { badRequest, notFound, forbidden, conflict } = require('../errors');
const {
  pageOptions, text, expectedVersion, integer
} = require('../validation');
const { getDoc, queryPage, countWhere, updateVersioned } = require('../db');
const { auditView, adminUserView, syncBatchView } = require('../views');
const { safeDiff } = require('../audit');
const { ROLES, ROLE_PERMISSIONS } = require('../permissions');

async function listAudit(ctx) {
  const { event } = ctx;
  const paging = pageOptions(event);
  const conditions = [];
  const auditAction = text(event.auditAction, 60);
  const targetType = text(event.targetType, 30);
  const targetId = text(event.targetId, 64);
  if (auditAction) conditions.push({ action: auditAction });
  if (targetType) conditions.push({ targetType });
  if (targetId) conditions.push({ targetId });
  const where = !conditions.length ? undefined
    : conditions.length === 1 ? conditions[0] : ctx._.and(conditions);
  const result = await queryPage(ctx.db, 'admin_audit_logs', {
    where,
    orderField: 'createdAt',
    order: 'desc',
    ...paging
  });
  return { ...result, list: result.list.map(auditView) };
}

async function listAdmins(ctx) {
  const paging = pageOptions(ctx.event);
  const result = await queryPage(ctx.db, 'admin_users', {
    orderField: 'createdAt',
    order: 'desc',
    ...paging
  });
  return { ...result, list: result.list.map(adminUserView) };
}

async function updateAdmin(ctx) {
  const { db, _, event, admin, now } = ctx;
  const id = text(event.id, 64);
  const expected = expectedVersion(event.version);
  const before = await getDoc(db, 'admin_users', id);
  if (!before) throw notFound('管理员不存在');
  const input = event.admin || event.patch || {};
  const data = {};
  if (input.role !== undefined) {
    if (!ROLES.includes(input.role)) throw badRequest('管理员角色不合法');
    data.role = input.role;
  }
  if (input.status !== undefined) {
    if (!['active', 'disabled'].includes(input.status)) throw badRequest('管理员状态不合法');
    data.status = input.status;
  }
  if (input.name !== undefined) {
    if (typeof input.name !== 'string') throw badRequest('显示名称不合法');
    data.name = text(input.name, 30);
    if (!data.name) throw badRequest('请填写显示名称');
  }
  if (!Object.keys(data).length) throw badRequest('没有需要更新的管理员内容');
  if (id === admin._id && (data.role && data.role !== 'owner' || data.status === 'disabled')) {
    throw forbidden('不能停用自己或移除自己的负责人角色');
  }
  const removingOwner = before.role === 'owner' && before.status === 'active'
    && ((data.role && data.role !== 'owner') || data.status === 'disabled');
  if (removingOwner) {
    const otherOwners = await countWhere(db, 'admin_users', {
      role: 'owner', status: 'active', _id: _.neq(id)
    });
    if (!otherOwners) throw conflict('至少保留一个启用状态的负责人');
  }
  data.updatedAt = now;
  await updateVersioned(db, _, 'admin_users', id, expected, data);
  const after = await getDoc(db, 'admin_users', id);
  await ctx.writeAudit({
    action: 'adminUser.update',
    targetType: 'adminUser',
    targetId: id,
    diff: safeDiff(before, after, ['name', 'role', 'status'])
  });
  return { admin: adminUserView(after) };
}

async function listSyncBatches(ctx) {
  const paging = pageOptions(ctx.event);
  const conditions = [];
  const type = text(ctx.event.type, 20);
  const status = text(ctx.event.status, 20);
  if (type) {
    if (!['inventory', 'ranks', 'products'].includes(type)) throw badRequest('同步类型不合法');
    conditions.push({ type });
  }
  if (status) {
    if (!['running', 'success', 'partial_success', 'failed'].includes(status)) {
      throw badRequest('同步状态不合法');
    }
    conditions.push({ status });
  }
  const where = !conditions.length ? undefined
    : conditions.length === 1 ? conditions[0] : ctx._.and(conditions);
  const result = await queryPage(ctx.db, 'sync_batches', {
    where, orderField: 'startedAt', order: 'desc', ...paging
  });
  return { ...result, list: result.list.map((item) => syncBatchView(item, false)) };
}

async function getSyncBatch(ctx) {
  const id = text(ctx.event.id, 64);
  const record = await getDoc(ctx.db, 'sync_batches', id);
  if (!record) throw notFound('同步批次不存在');
  return { batch: syncBatchView(record, true) };
}

async function getCurrentAdmin(ctx) {
  const { db, admin, now } = ctx;
  await db.collection('admin_users').doc(admin._id).update({
    data: { lastLoginAt: now }
  }).catch(() => null);
  const permissions = ROLE_PERMISSIONS[admin.role] || [];
  return {
    admin: adminUserView({ ...admin, lastLoginAt: now }),
    permissions
  };
}

module.exports = {
  listAudit, listAdmins, updateAdmin, listSyncBatches, getSyncBatch, getCurrentAdmin
};
