// 收藏：每个微信用户一条文档；商品输出复用 product-view 白名单。
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;
const { decorate, withFreshImageUrls } = require('./product-view.js');

const FAV = 'favorites';
const PRODUCTS = 'products';
const CUSTOMERS = 'customers';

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
  if (!OPENID) return { code: 4011, message: '缺少微信登录上下文，请在小程序端调用' };
  const approved = await isApproved(OPENID);
  const doc = await getDoc(OPENID);
  let ids = (doc && doc.productIds) || [];

  if (event.action === 'toggle') {
    const pid = String(event.productId || '');
    if (!pid) return { code: 4001, message: '缺少商品 ID' };
    if (ids.includes(pid)) ids = ids.filter((id) => id !== pid);
    else ids = [pid, ...ids];
    if (doc) await db.collection(FAV).doc(doc._id).update({ data: { productIds: ids, updatedAt: db.serverDate() } });
    else await db.collection(FAV).add({ data: { openid: OPENID, productIds: ids, createdAt: db.serverDate(), updatedAt: db.serverDate() } });
    return { code: 0, data: { favored: ids.includes(pid), ids } };
  }

  if (event.action === 'has') {
    return { code: 0, data: ids.includes(event.productId) };
  }

  if (event.action === 'list') {
    if (!ids.length) return { code: 0, data: [] };
    const res = await db.collection(PRODUCTS).where({ _id: _.in(ids), visible: _.neq(false) }).get();
    const map = {};
    res.data.forEach((product) => { map[product._id] = decorate(product, approved); });
    const ordered = ids.map((id) => map[id]).filter(Boolean);
    await withFreshImageUrls(cloud, ordered, false);
    return { code: 0, data: ordered };
  }

  return { code: 4004, message: `未知 action: ${event.action}` };
};
