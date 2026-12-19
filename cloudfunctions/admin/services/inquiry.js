'use strict';

const { badRequest, notFound } = require('../errors');
const { pageOptions, text, expectedVersion, normalizeFollowupInput, escapeRegExp } = require('../validation');
const { getDoc, getOne, queryPage, updateVersioned, attachItemUrls } = require('../db');
const { inquiryItemView, maskPhone } = require('../views');
const { safeDiff } = require('../audit');

function followupView(record) {
  if (!record) {
    return { status: 'to_contact', nextFollowUpAt: null, version: 1, updatedAt: null };
  }
  return {
    _id: record._id,
    status: record.status || 'to_contact',
    nextFollowUpAt: record.nextFollowUpAt || null,
    version: Number(record.version) || 1,
    updatedAt: record.updatedAt || null,
    updatedBy: record.updatedBy || ''
  };
}

async function findCustomer(ctx, wish) {
  if (wish.customerId) {
    const byId = await getDoc(ctx.db, 'customers', wish.customerId);
    if (byId) return byId;
  }
  if (wish.openid) return getOne(ctx.db, 'customers', { openid: wish.openid });
  return null;
}

function inquirySummary(wish, customer, followup) {
  const items = Array.isArray(wish.items) ? wish.items : [];
  const brands = [...new Set(items.map((item) => item.brand).filter(Boolean))];
  return {
    _id: wish._id,
    customerId: customer && customer._id || wish.customerId || '',
    phoneMasked: maskPhone(customer && customer.phone || wish.sharePhoneMasked),
    itemCount: items.length,
    totalQty: items.reduce((sum, item) => sum + (Number(item.qty) || 0), 0),
    brands,
    lastUpdatedAt: wish.updatedAt || null,
    lastSharedAt: wish.sharedAt || null,
    followup: followupView(followup)
  };
}

async function list(ctx) {
  const { db, _ } = ctx;
  const paging = pageOptions(ctx.event);
  const keyword = text(ctx.event.keyword, 30);
  let where;
  if (keyword) {
    const customers = await db.collection('customers')
      .where({ phone: db.RegExp({ regexp: escapeRegExp(keyword), options: 'i' }) })
      .limit(50)
      .get();
    const ids = customers.data.map((item) => item._id);
    const openids = customers.data.map((item) => item.openid).filter(Boolean);
    const conditions = [];
    if (ids.length) conditions.push({ customerId: _.in(ids) });
    if (openids.length) conditions.push({ openid: _.in(openids) });
    if (!conditions.length) return { list: [], ...paging, hasMore: false };
    where = conditions.length === 1 ? conditions[0] : _.or(conditions);
  }

  const result = await queryPage(db, 'wish_list', {
    where,
    orderField: 'updatedAt',
    order: 'desc',
    ...paging
  });
  const wishes = result.list;
  const ids = wishes.map((wish) => wish._id);
  const openids = wishes.map((wish) => wish.openid).filter(Boolean);
  const customerIds = wishes.map((wish) => wish.customerId).filter(Boolean);

  const [followupResult, customerResult] = await Promise.all([
    ids.length ? db.collection('inquiry_followups').where({ wishListId: _.in(ids) }).limit(50).get() : Promise.resolve({ data: [] }),
    (openids.length || customerIds.length) ? db.collection('customers').where(_.or([
      ...(openids.length ? [{ openid: _.in(openids) }] : []),
      ...(customerIds.length ? [{ _id: _.in(customerIds) }] : [])
    ])).limit(50).get() : Promise.resolve({ data: [] })
  ]);
  const followupMap = {};
  followupResult.data.forEach((item) => { followupMap[item.wishListId] = item; });
  const customerByOpenid = {};
  const customerById = {};
  customerResult.data.forEach((item) => {
    if (item.openid) customerByOpenid[item.openid] = item;
    customerById[item._id] = item;
  });

  return {
    ...result,
    list: wishes.map((wish) => inquirySummary(
      wish,
      customerById[wish.customerId] || customerByOpenid[wish.openid],
      followupMap[wish._id]
    ))
  };
}

async function get(ctx) {
  const { db, _ } = ctx;
  const id = text(ctx.event.id, 64);
  const wish = await getDoc(db, 'wish_list', id);
  if (!wish) throw notFound('意向单不存在');
  const customer = await findCustomer(ctx, wish);
  const followup = await getOne(db, 'inquiry_followups', { wishListId: id });
  const items = (Array.isArray(wish.items) ? wish.items : []).map(inquiryItemView);
  await attachItemUrls(ctx.cloud, items);

  const productIds = [...new Set(items.map((item) => item.productId).filter(Boolean))];
  let productMap = {};
  if (productIds.length) {
    const products = await db.collection('products')
      .where({ _id: _.in(productIds) })
      .limit(50)
      .get();
    products.data.forEach((product) => {
      productMap[product._id] = {
        currentSku: product.sku || '',
        currentPriceFen: Number(product.priceFen) || 0,
        currentStock: Math.max(0, Number(product.stock) || 0),
        currentIncoming: Math.max(0, Number(product.incoming) || 0),
        currentEta: product.eta || '',
        currentVisible: product.visible !== false,
        currentStatus: product.status || '',
        priceUpdatedAt: product.priceUpdatedAt || null
      };
    });
  }
  const detailedItems = items.map((item) => ({
    ...item,
    ...(productMap[item.productId] || {})
  }));

  const sharesResult = await db.collection('wish_shares')
    .where({ wishListId: id })
    .orderBy('createdAt', 'desc')
    .limit(20)
    .get()
    .catch(() => ({ data: [] }));
  const shares = sharesResult.data.map((share) => ({
    _id: share._id,
    shareId: share.shareId,
    status: share.status || 'active',
    createdAt: share.createdAt || null,
    revokedAt: share.revokedAt || null,
    version: Number(share.version) || 1,
    itemCount: Array.isArray(share.items) ? share.items.length : 0,
    totalQty: (share.items || []).reduce((sum, item) => sum + (Number(item.qty) || 0), 0)
  }));

  return {
    inquiry: inquirySummary(wish, customer, followup),
    items: detailedItems,
    shares,
    legacyShare: wish.shareId ? {
      shareId: wish.shareId,
      status: 'active',
      createdAt: wish.sharedAt || null,
      itemCount: Array.isArray(wish.sharedItems) ? wish.sharedItems.length : 0
    } : null
  };
}

async function updateFollowup(ctx) {
  const { db, _, event, admin, now } = ctx;
  const id = text(event.id, 64);
  const expected = expectedVersion(event.version);
  const input = normalizeFollowupInput(event.followup || event.patch || {});
  const wish = await getDoc(db, 'wish_list', id);
  if (!wish) throw notFound('意向单不存在');
  const before = await getOne(db, 'inquiry_followups', { wishListId: id });

  let version;
  let saved;
  if (!before) {
    if (expected !== 1) throw badRequest('跟进记录尚未创建，请刷新后重试');
    const data = {
      wishListId: id,
      customerId: wish.customerId || '',
      status: 'to_contact',
      nextFollowUpAt: null,
      ...input,
      version: 1,
      createdAt: now,
      updatedAt: now,
      updatedBy: admin._id
    };
    const added = await db.collection('inquiry_followups').add({ data });
    saved = { ...data, _id: added._id || added.id };
    version = 1;
  } else {
    await updateVersioned(db, _, 'inquiry_followups', before._id, expected, {
      ...input,
      updatedAt: now,
      updatedBy: admin._id
    });
    saved = await getDoc(db, 'inquiry_followups', before._id);
    version = expected + 1;
  }

  await ctx.writeAudit({
    action: 'inquiry.followup',
    targetType: 'wish',
    targetId: id,
    diff: safeDiff(before || {}, saved, ['status', 'nextFollowUpAt', 'assigneeAdminId'])
  });
  return { followup: followupView({ ...saved, version }) };
}

module.exports = { list, get, updateFollowup, followupView, inquirySummary };
