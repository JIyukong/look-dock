// services/customer.js —— 客户注册与审核状态
const { callCloud, isCloudNotReady } = require('../utils/request.js');
const { isCloudReady } = require('../config/env.js');
const { MOCK_CUSTOMER } = require('../mock/mock-data.js');

const MOCK_CUSTOMER_KEY = 'dk_mock_customer';

async function getCurrent() {
  if (!isCloudReady) {
    return wx.getStorageSync(MOCK_CUSTOMER_KEY) || null;
  }
  try {
    return await callCloud('customer', { action: 'getCurrent' });
  } catch (err) {
    if (isCloudNotReady(err)) return wx.getStorageSync(MOCK_CUSTOMER_KEY) || null;
    throw err;
  }
}

async function register(form) {
  if (!isCloudReady) {
    const record = { ...MOCK_CUSTOMER, ...form, status: 'pending', createdAt: '2026-12-15' };
    wx.setStorageSync(MOCK_CUSTOMER_KEY, record);
    getApp().globalData.customerInfo = record;
    return record;
  }
  try {
    return await callCloud('customer', { action: 'register', form });
  } catch (err) {
    if (isCloudNotReady(err)) {
      const record = { ...MOCK_CUSTOMER, ...form, status: 'pending' };
      wx.setStorageSync(MOCK_CUSTOMER_KEY, record);
      return record;
    }
    throw err;
  }
}

module.exports = {
  getCurrent,
  register
};
