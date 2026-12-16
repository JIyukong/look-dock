// utils/auth.js —— 登录态与客户态管理
const { callCloud } = require('./request.js');
const { CUSTOMER_STATUS } = require('./constants.js');

const OPENID_KEY = 'dk_openid';

// 静默登录：wx.login 的 code 交云函数换 openid，前端不接触 session_key（规避 E-03）
async function silentLogin() {
  const cached = wx.getStorageSync(OPENID_KEY);
  if (cached) {
    getApp().globalData.openid = cached;
    return cached;
  }
  const { code } = await wx.login();
  const data = await callCloud('login', { code });
  const openid = data.openid;
  wx.setStorageSync(OPENID_KEY, openid);
  getApp().globalData.openid = openid;
  return openid;
}

// 拉取当前客户档案（含审核状态）；未注册返回 null
async function fetchCustomer() {
  const info = await callCloud('customer', { action: 'getCurrent' });
  const app = getApp();
  app.globalData.customerInfo = info;
  return info;
}

// 提交店主注册资料
async function submitRegister(form) {
  return callCloud('customer', { action: 'register', form });
}

// 同步判断是否已审核通过
function isApproved() {
  const info = getApp().globalData.customerInfo;
  return !!info && info.status === CUSTOMER_STATUS.APPROVED;
}

module.exports = {
  silentLogin,
  fetchCustomer,
  submitRegister,
  isApproved
};
