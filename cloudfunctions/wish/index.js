// 云函数 wish：意向单（报货清单）。仅记录意向，不锁库存、不产生交易
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const COL = 'wish_list';

async function getDoc(openid) {
  const res = await db.collection(COL).where({ openid }).limit(1).get();
  return res.data[0] || null;
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  // 硬守卫：无微信上下文直接拒绝，避免查询报错与写入 openid 为空的脏文档
  if (!OPENID) return { code: 4011, message: '缺少微信登录上下文，请在小程序端调用' };
  const doc = await getDoc(OPENID);

  // 取清单
  if (event.action === 'list') {
    return { code: 0, data: (doc && doc.items) || [] };
  }

  // 加入（同款同规格去重，后加的置顶）
  if (event.action === 'add') {
    const item = event.item;
    if (!item || !item.productId) return { code: 4001, message: '意向单项不合法' };
    let items = (doc && doc.items) || [];
    items = [item, ...items.filter((x) => x.wishId !== item.wishId)];
    if (doc) {
      await db.collection(COL).doc(doc._id).update({ data: { items, updatedAt: db.serverDate() } });
    } else {
      await db.collection(COL).add({ data: { openid: OPENID, items, createdAt: db.serverDate(), updatedAt: db.serverDate() } });
    }
    return { code: 0, data: items };
  }

  // 删除
  if (event.action === 'remove') {
    const items = ((doc && doc.items) || []).filter((x) => x.wishId !== event.wishId);
    if (doc) await db.collection(COL).doc(doc._id).update({ data: { items, updatedAt: db.serverDate() } });
    return { code: 0, data: items };
  }

  // 清空
  if (event.action === 'clear') {
    if (doc) await db.collection(COL).doc(doc._id).update({ data: { items: [], updatedAt: db.serverDate() } });
    return { code: 0, data: [] };
  }

  return { code: 4004, message: `未知 action: ${event.action}` };
};
