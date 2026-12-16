// 云函数 login：只返回微信上下文中的 OPENID，不提前创建客户档案、不记录登录日志
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  // 硬守卫：无微信上下文直接拒绝，避免空身份被当成有效用户
  if (!OPENID) return { code: 4011, message: '缺少微信登录上下文，请在小程序端调用' };

  return { code: 0, data: { openid: OPENID } };
};
