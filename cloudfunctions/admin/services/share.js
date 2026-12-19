'use strict';

const { badRequest, notFound, conflict } = require('../errors');
const { pageOptions, text, expectedVersion } = require('../validation');
const { getDoc, getOne, queryPage, updateVersioned, attachItemUrls } = require('../db');
const { shareView, inquiryItemView } = require('../views');
const { safeDiff } = require('../audit');

async function list(ctx) {
  const { db, _ } = ctx;
  const paging = pageOptions(ctx.event);
  const conditions = [];
  const wishListId = text(ctx.event.wishListId, 64);
  const customerId = text(ctx.event.customerId, 64);
  const status = text(ctx.event.status, 20);
  if (wishListId) conditions.push({ wishListId });
  if (customerId) conditions.push({ customerId });
  if (status) {
    if (!['active', 'revoked', 'expired'].includes(status)) throw badRequest('分享状态不合法');
    conditions.push({ status });
  }
  const where = !conditions.length ? undefined
    : conditions.length === 1 ? conditions[0] : _.and(conditions);
  const result = await queryPage(db, 'wish_shares', {
    where,
    orderField: 'createdAt',
    order: 'desc',
    ...paging
  });
  return { ...result, list: result.list.map((record) => shareView(record, false)) };
}

async function findShare(ctx) {
  const shareId = text(ctx.event.shareId, 64);
  const id = text(ctx.event.id, 64);
  if (!shareId && !id) throw badRequest('缺少分享标识');
  const record = shareId
    ? await getOne(ctx.db, 'wish_shares', { shareId })
    : await getDoc(ctx.db, 'wish_shares', id);
  if (!record) throw notFound('分享快照不存在');
  return record;
}

async function get(ctx) {
  const record = await findShare(ctx);
  const items = (Array.isArray(record.items) ? record.items : []).map(inquiryItemView);
  await attachItemUrls(ctx.cloud, items);
  return { share: shareView(record, false), items };
}

async function revoke(ctx) {
  const { db, _, admin, now } = ctx;
  const before = await findShare(ctx);
  if (before.status === 'revoked') throw conflict('该分享已经撤销');
  const expected = expectedVersion(ctx.event.version);
  const version = await updateVersioned(db, _, 'wish_shares', before._id, expected, {
    status: 'revoked',
    revokedAt: now,
    revokedBy: admin._id
  });
  const after = await getDoc(db, 'wish_shares', before._id);
  await ctx.writeAudit({
    action: 'share.revoke',
    targetType: 'share',
    targetId: before.shareId || before._id,
    diff: safeDiff(before, after, ['status', 'revokedAt'])
  });
  return { share: { ...shareView(after, false), version } };
}

module.exports = { list, get, revoke };
