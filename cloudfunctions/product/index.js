// 商品云函数：场景列表 / 条件列表 / 详情。
// 所有输出经 product-view 白名单裁剪；销量件数、成本、供应商等字段不进入视图模型。
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;
const {
  RANK_PERIODS,
  startOfTodayInChina,
  decorate,
  withFreshImageUrls
} = require('./product-view.js');

const PRODUCTS = 'products';
const CUSTOMERS = 'customers';
const PAGE_SIZE_MAX = 50;
const VALID_PERIODS = RANK_PERIODS.map((item) => item.key);

async function isApproved(openid) {
  if (!openid) return false;
  const res = await db.collection(CUSTOMERS).where({ openid }).limit(1).get();
  return !!res.data[0] && res.data[0].status === 'approved';
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizePeriod(value) {
  return VALID_PERIODS.includes(value) ? value : 'd7';
}

function buildSceneQuery(scene, brand, period) {
  const conditions = [{ visible: _.neq(false) }];
  if (brand) conditions.push({ brand });

  let orderField = 'launchDate';
  let order = 'desc';
  const today = startOfTodayInChina();

  if (scene === 'new') {
    const cutoff = new Date(today.getTime() - 14 * 86400000);
    const cutoffText = cutoff.toISOString().slice(0, 10);
    const todayText = today.toISOString().slice(0, 10);
    // 未来上架日期属于“待上架”，不能混入最近上新。
    conditions.push({ launchDate: _.gte(cutoffText).lte(todayText) });
  } else if (scene === 'hot') {
    const rankField = `ranks.${period}`;
    conditions.push({ [rankField]: _.exists(true) });
    conditions.push({ [rankField]: _.gt(0) });
    orderField = rankField;
    order = 'asc';
  } else if (scene === 'stock') {
    conditions.push({ stock: _.gt(0) });
    orderField = 'stock';
    order = 'asc';
  } else if (scene === 'reorder') {
    conditions.push(_.or([{ status: 'presale' }, { incoming: _.gt(0) }]));
  }

  return { where: conditions.length === 1 ? conditions[0] : _.and(conditions), orderField, order };
}

async function getPage(where, orderField, order, page, size) {
  const skip = (page - 1) * size;
  const res = await db
    .collection(PRODUCTS)
    .where(where)
    .orderBy(orderField, order)
    .skip(skip)
    .limit(size + 1)
    .get();
  const hasMore = res.data.length > size;
  return { records: res.data.slice(0, size), hasMore };
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const approved = await isApproved(OPENID);
  const size = Math.min(Math.max(Number(event.size) || 10, 1), PAGE_SIZE_MAX);
  const page = Math.max(Number(event.page) || 1, 1);

  if (event.action === 'sceneList') {
    const period = normalizePeriod(event.period);
    const { where, orderField, order } = buildSceneQuery(event.scene, event.brand || '', period);
    const { records, hasMore } = await getPage(where, orderField, order, page, size);
    const list = records.map((product) => decorate(product, approved, period));
    await withFreshImageUrls(cloud, list, false);
    return { code: 0, data: { list, hasMore, approved, rankWindowEnd: list[0] && list[0].rankWindowEnd } };
  }

  if (event.action === 'list') {
    const conditions = [{ visible: _.neq(false) }];
    if (event.brand) conditions.push({ brand: event.brand });
    if (event.category) conditions.push({ category: event.category });
    if (event.keyword) {
      const keyword = escapeRegExp(String(event.keyword).trim());
      if (keyword) {
        const reg = db.RegExp({ regexp: keyword, options: 'i' });
        conditions.push(_.or([{ name: reg }, { sku: reg }, { categoryName: reg }, { material: reg }]));
      }
    }
    const where = conditions.length === 1 ? conditions[0] : _.and(conditions);
    const { records, hasMore } = await getPage(where, 'launchDate', 'desc', page, size);
    const list = records.map((product) => decorate(product, approved));
    await withFreshImageUrls(cloud, list, false);
    return { code: 0, data: { list, hasMore, approved } };
  }

  if (event.action === 'detail') {
    const id = String(event.id || '').trim();
    if (!id) return { code: 4001, message: '缺少商品 ID' };
    const res = await db.collection(PRODUCTS).where(_.or([{ _id: id }, { sku: id }])).limit(1).get();
    const product = res.data[0];
    if (!product || product.visible === false) return { code: 4040, message: '款式不存在' };
    const view = decorate(product, approved);
    await withFreshImageUrls(cloud, [view], true);
    return { code: 0, data: view };
  }

  return { code: 4004, message: `未知 action: ${event.action}` };
};
