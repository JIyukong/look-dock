// 云函数 customer：店主注册资料、查询当前客户审核状态
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

async function getCurrentCustomer(openid) {
  const res = await db.collection('customers').where({ openid }).limit(1).get();
  return res.data[0] || null;
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  // 硬守卫：无微信上下文直接拒绝，避免查询报错与写入 openid 为空的脏文档
  if (!OPENID) return { code: 4011, message: '缺少微信登录上下文，请在小程序端调用' };
  const { action } = event;

  if (action === 'getCurrent') {
    const record = await getCurrentCustomer(OPENID);
    return { code: 0, data: record };
  }

  if (action === 'register') {
    const form = event.form || {};
    const cleanText = (value, maxLength) =>
      typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
    const shopName = cleanText(form.shopName, 60);
    const contactName = cleanText(form.contactName, 30);
    const remark = cleanText(form.remark, 200);
    // 最小必要：仅收集门店名称、联系人称呼和选填备注，不收集手机号与地址
    if (!shopName || !contactName) {
      return { code: 4001, message: '门店名称和联系人必填' };
    }
    const existing = await getCurrentCustomer(OPENID);
    const payload = {
      shopName,
      contactName,
      remark,
      updatedAt: db.serverDate()
    };

    if (!existing) {
      await db.collection('customers').add({
        data: {
          openid: OPENID,
          ...payload,
          status: 'pending',
          createdAt: db.serverDate()
        }
      });
    } else {
      // 已通过审核的资料不允许自助改回 pending；被拒/待审可重新提交
      const nextStatus = existing.status === 'approved' ? 'approved' : 'pending';
      await db.collection('customers').doc(existing._id).update({
        data: { ...payload, status: nextStatus }
      });
    }
    const record = await getCurrentCustomer(OPENID);
    return { code: 0, data: record };
  }

  return { code: 4004, message: `未知 action: ${action}` };
};
