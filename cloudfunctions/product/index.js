// 云函数 product：场景列表 / 条件列表 / 详情
// 关键安全：价格、真实库存、预售出货日由云端按客户审核状态裁剪，未审核绝不下发真实值
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const PRODUCTS = 'products';
const CUSTOMERS = 'customers';
const PAGE_SIZE_MAX = 50;

// 真实库存数 → 三档（未审核客户可见）
function toStockLevel(stock) {
  const n = Number(stock) || 0;
  if (n <= 0) return 'empty';
  if (n <= 20) return 'tight';
  return 'enough';
}

// 字段裁剪：未审核客户拿不到批发价、真实库存件数、预售出货日
function sanitize(product, approved) {
  if (!product) return product;
  const out = { ...product };
  if (!approved) {
    delete out.priceFen;
    delete out.marketFen;
    delete out.eta;
    out.stockLevel = toStockLevel(out.stock);
    delete out.stock; // 真实件数绝不下发
  }
  return out;
}

async function isApproved(openid) {
  // 无微信上下文（管理端/定时触发/控制台测试）按未审核访客处理，避免 where(undefined) 抛错
  if (!openid) return false;
  const res = await db.collection(CUSTOMERS).where({ openid }).limit(1).get();
  return !!res.data[0] && res.data[0].status === 'approved';
}

// 构造场景查询
function buildSceneQuery(scene, brand) {
  const base = {};
  if (brand) base.brand = brand;
  switch (scene) {
    case 'new':
      return { query: { ...base }, orderField: 'launchDate', order: 'desc' };
    case 'hot':
      return { query: { ...base }, orderField: 'salesCount', order: 'desc' };
    case 'stock':
      // 有剩余库存且未售罄，按库存升序（越少越靠前，制造捡漏紧迫感）
      return {
        query: { ...base, status: _.neq('sold_out'), stock: _.gt(0) },
        orderField: 'stock',
        order: 'asc'
      };
    case 'reorder':
      return { query: { ...base, status: _.in(['on_sale', 'presale']) }, orderField: 'launchDate', order: 'desc' };
    default:
      return { query: { ...base }, orderField: 'launchDate', order: 'desc' };
  }
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const approved = await isApproved(OPENID);
  const size = Math.min(Number(event.size) || 10, PAGE_SIZE_MAX);
  const page = Math.max(Number(event.page) || 1, 1);
  const skip = (page - 1) * size;

  // 场景列表
  if (event.action === 'sceneList') {
    const { query, orderField, order } = buildSceneQuery(event.scene, event.brand || '');
    const res = await db
      .collection(PRODUCTS)
      .where(query)
      .orderBy(orderField, order)
      .skip(skip)
      .limit(size)
      .get();
    const list = res.data.map((p) => sanitize(p, approved));
    return { code: 0, data: { list, hasMore: list.length === size, total: list.length } };
  }

  // 条件列表（品牌/品类/关键词）
  if (event.action === 'list') {
    const conditions = [];
    if (event.brand) conditions.push({ brand: event.brand });
    if (event.category) conditions.push({ category: event.category });
    if (event.keyword) {
      const reg = db.RegExp({ regexp: event.keyword, options: 'i' });
      conditions.push(_.or([{ name: reg }, { sku: reg }, { material: reg }]));
    }
    const where = conditions.length ? _.and(conditions) : {};
    const res = await db
      .collection(PRODUCTS)
      .where(where)
      .orderBy('launchDate', 'desc')
      .skip(skip)
      .limit(size)
      .get();
    const list = res.data.map((p) => sanitize(p, approved));
    return { code: 0, data: { list, hasMore: list.length === size, total: list.length } };
  }

  // 详情
  if (event.action === 'detail') {
    const res = await db.collection(PRODUCTS).doc(event.id).get().catch(() => null);
    if (!res || !res.data) return { code: 4040, message: '款式不存在' };
    return { code: 0, data: sanitize(res.data, approved) };
  }

  return { code: 4004, message: `未知 action: ${event.action}` };
};
