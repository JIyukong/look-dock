// services/wish.js —— 意向单（报货清单）。不锁库存、不产生交易，仅汇总后转发销售
const { callCloud, isCloudNotReady } = require('../utils/request.js');
const { isCloudReady } = require('../config/env.js');

const MOCK_WISH_KEY = 'dk_mock_wish';

function readMock() {
  return wx.getStorageSync(MOCK_WISH_KEY) || [];
}
function writeMock(list) {
  wx.setStorageSync(MOCK_WISH_KEY, list);
}

async function addItem(product, pick) {
  const item = {
    wishId: `${product._id}_${pick.color}_${pick.size}`,
    productId: product._id,
    sku: product.sku,
    name: product.name,
    cover: product.cover,
    brand: product.brand,
    color: pick.color,
    size: pick.size,
    qty: Number(pick.qty) || 1,
    minOrder: product.minOrder || 1,
    addedAt: Date.now()
  };
  if (!isCloudReady) {
    const list = readMock().filter((x) => x.wishId !== item.wishId);
    list.unshift(item);
    writeMock(list);
    return list;
  }
  try {
    return await callCloud('wish', { action: 'add', item });
  } catch (err) {
    if (isCloudNotReady(err)) {
      const list = readMock().filter((x) => x.wishId !== item.wishId);
      list.unshift(item);
      writeMock(list);
      return list;
    }
    throw err;
  }
}

async function removeItem(wishId) {
  if (!isCloudReady) {
    const list = readMock().filter((x) => x.wishId !== wishId);
    writeMock(list);
    return list;
  }
  try {
    return await callCloud('wish', { action: 'remove', wishId });
  } catch (err) {
    if (isCloudNotReady(err)) {
      const list = readMock().filter((x) => x.wishId !== wishId);
      writeMock(list);
      return list;
    }
    throw err;
  }
}

async function list() {
  if (!isCloudReady) return readMock();
  try {
    return await callCloud('wish', { action: 'list' });
  } catch (err) {
    if (isCloudNotReady(err)) return readMock();
    throw err;
  }
}

async function clear() {
  if (!isCloudReady) {
    writeMock([]);
    return [];
  }
  try {
    return await callCloud('wish', { action: 'clear' });
  } catch (err) {
    if (isCloudNotReady(err)) {
      writeMock([]);
      return [];
    }
    throw err;
  }
}

async function createShare() {
  if (!isCloudReady) return { shareId: '', phoneMasked: '' };
  return callCloud('wish', { action: 'createShare' });
}

async function getShared(shareId) {
  return callCloud('wish', { action: 'getShared', shareId });
}

// 生成发给销售的报货清单文本（复制/分享页共用）
function buildShareText(list, phoneMasked) {
  if (!list || !list.length) return '';
  const lines = [];
  lines.push(`【报货清单】${phoneMasked || '店主'}`);
  list.forEach((it, idx) => {
    lines.push(
      `${idx + 1}. 款号 ${it.sku}｜${it.name}｜${it.color}/${it.size}｜数量 ${it.qty}（起批 ${it.minOrder} 件）`
    );
  });
  lines.push(`共 ${list.length} 个款，请销售确认库存与排期。`);
  return lines.join('\n');
}

module.exports = {
  addItem,
  removeItem,
  list,
  clear,
  createShare,
  getShared,
  buildShareText
};
