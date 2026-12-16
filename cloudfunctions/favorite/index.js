// 云函数 favorite：收藏切换 / 判断 / 列表（列表同样按审核状态裁剪敏感字段）
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const FAV = 'favorites';
const PRODUCTS = 'products';
const CUSTOMERS = 'customers';

function toStockLevel(stock) {
  const n = Number(stock) || 0;
  if (n <= 0) return 'empty';
  if (n <= 20) return 'tight';
  return 'enough';
}
function sanitize(product, approved) {
  if (!product || approved) return product;
  const out = { ...product };
  delete out.priceFen;
  delete out.marketFen;
  delete out.eta;
  out.stockLevel = toStockLevel(out.stock);
  delete out.stock;
  return out;
}

async function getDoc(openid) {
  const res = await db.collection(FAV).where({ openid }).limit(1).get();
  return res.data[0] || null;
}
async function isApproved(openid) {
  const res = await db.collection(CUSTOMERS).where({ openid }).limit(1).get();
  return !!res.data[0] && res.data[0].status === 'approved';
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  // 硬守卫：无微信上下文直接拒绝，避免查询报错与写入 openid 为空的脏文档
  if (!OPENID) return { code: 4011, message: '缺少微信登录上下文，请在小程序端调用' };
  const approved = await isApproved(OPENID);
  const doc = await getDoc(OPENID);
  let ids = (doc && doc.productIds) || [];

  if (event.action === 'toggle') {
    const pid = event.productId;
    if (ids.includes(pid)) ids = ids.filter((id) => id !== pid);
    else ids = [pid, ...ids];
    if (doc) await db.collection(FAV).doc(doc._id).update({ data: productIds(ids) });
    else await db.collection(FAV).add({ data: { openid: OPENID, productIds: ids, createdAt: db.serverDate() } });
    return { code: 0, data: { favored: ids.includes(pid), ids } };
  }

  if (event.action === 'has') {
    return { code: 0, data: ids.includes(event.productId) };
  }

  if (event.action === 'list') {
    if (!ids.length) return { code: 0, data: [] };
    const res = await db.collection(PRODUCTS).where({ _id: _.in(ids) }).get();
    // 按收藏顺序排列
    const map = {};
    res.data.forEach((p) => { map[p._id] = sanitize(p, approved); });
    const ordered = ids.map((id) => map[id]).filter(Boolean);
    return { code: 0, data: ordered };
  }

  return { code: 4004, message: `未知 action: ${event.action}` };
};

function productIds(ids) {
  return { productIds: ids, updatedAt: db.serverDate() };
}
