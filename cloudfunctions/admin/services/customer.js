'use strict';

const { badRequest, notFound, forbidden, conflict } = require('../errors');
const {
  CUSTOMER_STATUSES, pageOptions, text, expectedVersion,
  normalizeReviewAction, escapeRegExp
} = require('../validation');
const {
  getDoc, queryPage, updateVersioned, attachAvatarUrls
} = require('../db');
const { customerView, pick } = require('../views');
const { safeDiff } = require('../audit');

function nextReviewStatus(current, action, targetStatus, role) {
  if (['ban', 'restore'].includes(action) && role !== 'owner') {
    throw forbidden(action === 'ban' ? '停用客户仅负责人可操作' : '恢复客户仅负责人可操作');
  }
  const next = normalizeReviewAction(action, targetStatus);
  const allowed = {
    approve: ['pending', 'rejected'],
    reject: ['pending'],
    ban: ['approved'],
    restore: ['banned']
  };
  if (!(allowed[action] || []).includes(current)) {
    throw conflict('当前客户状态不允许这次操作，请刷新后查看最新状态');
  }
  if (action === 'restore' && !['approved', 'rejected'].includes(next)) {
    throw badRequest('恢复状态不合法');
  }
  return next;
}

async function list(ctx) {
  const { db, event } = ctx;
  const paging = pageOptions(event);
  const conditions = [];
  const status = text(event.status, 20);
  if (status) {
    if (!CUSTOMER_STATUSES.includes(status)) throw badRequest('客户状态筛选不合法');
    conditions.push({ status });
  }
  const keyword = text(event.keyword, 30);
  if (keyword) {
    conditions.push({
      phone: db.RegExp({ regexp: escapeRegExp(keyword), options: 'i' })
    });
  }
  const where = conditions.length === 0 ? undefined
    : conditions.length === 1 ? conditions[0] : ctx._.and(conditions);
  const result = await queryPage(db, 'customers', {
    where,
    orderField: 'createdAt',
    order: 'desc',
    ...paging
  });
  const views = result.list.map(customerView);
  await attachAvatarUrls(ctx.cloud, views);
  return { ...result, list: views };
}

async function detail(ctx) {
  const { db, event } = ctx;
  const id = text(event.id, 64);
  const record = await getDoc(db, 'customers', id);
  if (!record) throw notFound('客户不存在');
  const views = [customerView(record)];
  await attachAvatarUrls(ctx.cloud, views);

  let inquirySummary = null;
  if (record.openid || record._id) {
    const conditions = [{ customerId: record._id }];
    if (record.openid) conditions.push({ openid: record.openid });
    const wish = await db.collection('wish_list')
      .where(ctx._.or(conditions))
      .orderBy('updatedAt', 'desc')
      .limit(1)
      .get()
      .catch(() => ({ data: [] }));
    const latest = wish.data[0];
    if (latest) {
      const items = Array.isArray(latest.items) ? latest.items : [];
      inquirySummary = {
        wishListId: latest._id,
        itemCount: items.length,
        totalQty: items.reduce((sum, item) => sum + (Number(item.qty) || 0), 0),
        lastUpdatedAt: latest.updatedAt || null,
        lastSharedAt: latest.sharedAt || null
      };
    }
  }
  return { customer: views[0], inquirySummary };
}

async function revealPhone(ctx) {
  const { db, event, admin, requestId, now } = ctx;
  const id = text(event.id, 64);
  const record = await getDoc(db, 'customers', id);
  if (!record) throw notFound('客户不存在');
  await ctx.writeAudit({
    action: 'phone.reveal',
    targetType: 'customer',
    targetId: id,
    diff: null
  });
  return {
    id,
    phone: String(record.phone || ''),
    revealedAt: now,
    actorId: admin._id,
    requestId
  };
}

async function review(ctx) {
  const { db, _, event, admin, now } = ctx;
  const id = text(event.id, 64);
  const expected = expectedVersion(event.version);
  const before = await getDoc(db, 'customers', id);
  if (!before) throw notFound('客户不存在');
  const reviewAction = text(event.reviewAction, 20);
  const nextStatus = nextReviewStatus(
    before.status || 'pending', reviewAction, event.targetStatus, admin.role
  );
  const data = {
    status: nextStatus,
    reviewedAt: now,
    reviewedBy: admin._id,
    statusChangedAt: now,
    updatedAt: now
  };
  const version = await updateVersioned(db, _, 'customers', id, expected, data);
  const after = await getDoc(db, 'customers', id);
  await ctx.writeAudit({
    action: `customer.${reviewAction}`,
    targetType: 'customer',
    targetId: id,
    diff: safeDiff(before, after, ['status', 'reviewedBy'])
  });
  return { customer: customerView({ ...after, version }) };
}

module.exports = { list, detail, revealPhone, review, nextReviewStatus };
