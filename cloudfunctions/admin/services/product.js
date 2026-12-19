'use strict';

const { badRequest, notFound, conflict, forbidden } = require('../errors');
const {
  PRODUCT_STATUSES, pageOptions, text, expectedVersion, booleanValue,
  normalizeProductInput, escapeRegExp
} = require('../validation');
const {
  getDoc, getOne, queryPage, updateVersioned, attachProductUrls
} = require('../db');
const { productView } = require('../views');
const { safeDiff } = require('../audit');
const { decorate, withFreshImageUrls } = require('../product-view');

const SORT_FIELDS = ['updatedAt', 'createdAt', 'stockUpdatedAt', 'launchDate', 'priceFen'];

function buildConditions(ctx, event) {
  const { _, db } = ctx;
  const conditions = [];
  const brand = text(event.brand, 20);
  if (brand) {
    if (!['welover', 'apecta'].includes(brand)) throw badRequest('品牌筛选不合法');
    conditions.push({ brand });
  }
  const status = text(event.status, 20);
  if (status) {
    if (!PRODUCT_STATUSES.includes(status)) throw badRequest('销售状态不合法');
    conditions.push({ status });
  }
  const category = text(event.category, 30);
  if (category) conditions.push({ category });
  if (event.visible === true || event.visible === 'true') conditions.push({ visible: true });
  if (event.visible === false || event.visible === 'false') conditions.push({ visible: false });

  const keyword = text(event.keyword, 40);
  if (keyword) {
    const regexp = db.RegExp({ regexp: escapeRegExp(keyword), options: 'i' });
    conditions.push(_.or([{ sku: regexp }, { name: regexp }]));
  }

  const stockState = text(event.stockState, 30);
  if (stockState === 'out') conditions.push({ stock: _.lte(0) });
  if (stockState === 'negative') conditions.push({ stock: _.lt(0) });
  if (stockState === 'incoming') conditions.push({ incoming: _.gt(0) });
  if (stockState === 'out_with_incoming') {
    conditions.push({ stock: _.lte(0), incoming: _.gt(0) });
  }
  if (stockState === 'missing_launch') {
    conditions.push(_.or([
      { launchDate: '' },
      { launchDate: null },
      { launchDate: _.exists(false) }
    ]));
  }
  if (stockState === 'missing_image') {
    conditions.push(_.or([
      { cover: '' },
      { cover: null },
      { cover: _.exists(false) }
    ]));
  }
  return conditions;
}

function whereFromConditions(_, conditions) {
  if (!conditions.length) return undefined;
  return conditions.length === 1 ? conditions[0] : _.and(conditions);
}

function assertOperatorFieldAccess(role, before, input) {
  if (role === 'owner') return;
  const changes = changedProductInput(before, input);
  if (changes.priceFen !== undefined || changes.minOrder !== undefined) {
    throw forbidden('批发价和起批量仅负责人可修改');
  }
  const stockChanged = changes.stock !== undefined;
  const incomingChanged = changes.incoming !== undefined || changes.eta !== undefined;
  if ((stockChanged || incomingChanged) && before && before.stockSource === 'etl') {
    throw conflict('该商品库存由同步任务维护，请先切换为手工维护模式');
  }
}

function sameProductValue(beforeValue, nextValue) {
  if (beforeValue === nextValue) return true;
  const beforeEmpty = beforeValue === undefined || beforeValue === null || beforeValue === '';
  const nextEmpty = nextValue === undefined || nextValue === null || nextValue === '';
  if (beforeEmpty && nextEmpty) return true;
  if (Array.isArray(beforeValue) && Array.isArray(nextValue)) {
    return JSON.stringify(beforeValue) === JSON.stringify(nextValue);
  }
  return false;
}

function changedProductInput(before, input) {
  return Object.fromEntries(Object.entries(input).filter(([field, value]) => (
    !sameProductValue(before ? before[field] : undefined, value)
  )));
}

async function list(ctx) {
  const { event } = ctx;
  const paging = pageOptions(event);
  const sortField = SORT_FIELDS.includes(event.sortField) ? event.sortField : 'updatedAt';
  const sortOrder = event.sortOrder === 'asc' ? 'asc' : 'desc';
  const result = await queryPage(ctx.db, 'products', {
    where: whereFromConditions(ctx._, buildConditions(ctx, event)),
    orderField: sortField,
    order: sortOrder,
    ...paging
  });
  const views = result.list.map((record) => productView(record, false));
  await attachProductUrls(ctx.cloud, views, false);
  return { ...result, list: views };
}

async function get(ctx) {
  const id = text(ctx.event.id, 64);
  const record = await getDoc(ctx.db, 'products', id);
  if (!record) throw notFound('商品不存在');
  const view = productView(record, true);
  await attachProductUrls(ctx.cloud, [view], true);
  return { product: view };
}

async function create(ctx) {
  const { db, _, event, admin, now } = ctx;
  const rawInput = event.product || event.input || {};
  if (admin.role !== 'owner' && rawInput && typeof rawInput === 'object'
    && (rawInput.priceFen !== undefined || rawInput.minOrder !== undefined)) {
    throw forbidden('批发价和起批量仅负责人可修改');
  }
  const input = normalizeProductInput(rawInput, true);
  if (admin.role !== 'owner' && rawInput.visible === undefined) input.visible = false;
  const duplicate = await getOne(db, 'products', { sku: input.sku });
  if (duplicate) throw conflict('该款号已存在，请勿重复新建');

  const data = {
    ...input,
    version: 1,
    stockSource: 'manual',
    createdAt: now,
    updatedAt: now,
    ...(input.priceFen !== undefined ? { priceUpdatedAt: now } : {}),
    stockUpdatedAt: now
  };
  const added = await db.collection('products').add({ data });
  const id = added._id || added.id;
  const after = await getDoc(db, 'products', id);
  await ctx.writeAudit({
    action: 'product.create',
    targetType: 'product',
    targetId: id,
    diff: safeDiff({}, after)
  });
  const view = productView(after, true);
  await attachProductUrls(ctx.cloud, [view], true);
  return { product: view };
}

async function update(ctx) {
  const { db, _, event, admin, now } = ctx;
  const id = text(event.id, 64);
  const expected = expectedVersion(event.version);
  const before = await getDoc(db, 'products', id);
  if (!before) throw notFound('商品不存在');
  const input = normalizeProductInput(event.product || event.input || event.patch || {}, false);
  if (input.sku !== undefined && input.sku !== String(before.sku || '').toUpperCase()) {
    throw badRequest('款号是库存与排名关联键，创建后不能在普通编辑中修改');
  }
  delete input.sku;
  if (!Object.keys(input).length) throw badRequest('没有需要保存的商品内容');
  assertOperatorFieldAccess(admin.role, before, input);
  const changes = changedProductInput(before, input);
  if (!Object.keys(changes).length) {
    const view = productView(before, true);
    await attachProductUrls(ctx.cloud, [view], true);
    return { product: view, unchanged: true };
  }

  const data = { ...changes, updatedAt: now };
  if (changes.priceFen !== undefined) data.priceUpdatedAt = now;
  if (changes.stock !== undefined) {
    data.stockSource = 'manual';
    data.stockUpdatedAt = now;
  }
  if (changes.incoming !== undefined) data.stockUpdatedAt = now;
  const version = await updateVersioned(db, _, 'products', id, expected, data);
  const after = await getDoc(db, 'products', id);
  await ctx.writeAudit({
    action: 'product.update',
    targetType: 'product',
    targetId: id,
    diff: safeDiff(before, after)
  });
  const view = productView({ ...after, version }, true);
  await attachProductUrls(ctx.cloud, [view], true);
  return { product: view };
}

async function setVisibility(ctx) {
  const { db, _, event, now } = ctx;
  const id = text(event.id, 64);
  const expected = expectedVersion(event.version);
  const visible = booleanValue(event.visible, '可见性');
  const before = await getDoc(db, 'products', id);
  if (!before) throw notFound('商品不存在');
  if (before.visible === visible) return { product: productView(before, false) };
  const version = await updateVersioned(db, _, 'products', id, expected, {
    visible,
    updatedAt: now
  });
  const after = await getDoc(db, 'products', id);
  await ctx.writeAudit({
    action: visible ? 'product.show' : 'product.hide',
    targetType: 'product',
    targetId: id,
    diff: safeDiff(before, after, ['visible'])
  });
  return { product: productView({ ...after, version }, false) };
}

async function previewCustomerView(ctx) {
  const id = text(ctx.event.id, 64);
  const record = await getDoc(ctx.db, 'products', id);
  if (!record) throw notFound('商品不存在');
  const guest = decorate(record, false, '');
  const approved = decorate(record, true, '');
  await withFreshImageUrls(ctx.cloud, [guest], true);
  await withFreshImageUrls(ctx.cloud, [approved], true);
  return { guest, approved };
}

module.exports = {
  list, get, create, update, setVisibility, previewCustomerView,
  buildConditions, whereFromConditions, assertOperatorFieldAccess, changedProductInput
};
