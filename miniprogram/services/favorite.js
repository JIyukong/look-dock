// services/favorite.js —— 收藏
const { callCloud, isCloudNotReady } = require('../utils/request.js');
const { isCloudReady } = require('../config/env.js');
const { MOCK_PRODUCTS } = require('../mock/mock-data.js');

const MOCK_FAV_KEY = 'dk_mock_fav';

function readMockIds() {
  return wx.getStorageSync(MOCK_FAV_KEY) || [];
}
function writeMockIds(ids) {
  wx.setStorageSync(MOCK_FAV_KEY, ids);
}

async function toggle(productId) {
  if (!isCloudReady) {
    let ids = readMockIds();
    if (ids.includes(productId)) ids = ids.filter((id) => id !== productId);
    else ids = [productId, ...ids];
    writeMockIds(ids);
    return { favored: ids.includes(productId), ids };
  }
  try {
    return await callCloud('favorite', { action: 'toggle', productId });
  } catch (err) {
    if (isCloudNotReady(err)) {
      let ids = readMockIds();
      if (ids.includes(productId)) ids = ids.filter((id) => id !== productId);
      else ids = [productId, ...ids];
      writeMockIds(ids);
      return { favored: ids.includes(productId), ids };
    }
    throw err;
  }
}

async function has(productId) {
  if (!isCloudReady) return readMockIds().includes(productId);
  try {
    return await callCloud('favorite', { action: 'has', productId });
  } catch (err) {
    if (isCloudNotReady(err)) return readMockIds().includes(productId);
    throw err;
  }
}

async function list() {
  if (!isCloudReady) {
    const ids = readMockIds();
    return MOCK_PRODUCTS.filter((p) => ids.includes(p._id));
  }
  try {
    return await callCloud('favorite', { action: 'list' });
  } catch (err) {
    if (isCloudNotReady(err)) {
      const ids = readMockIds();
      return MOCK_PRODUCTS.filter((p) => ids.includes(p._id));
    }
    throw err;
  }
}

module.exports = {
  toggle,
  has,
  list
};
