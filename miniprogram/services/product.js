// services/product.js —— 商品/场景查询服务（云端走云函数，未配置走 mock）
const { callCloud, isCloudNotReady } = require('../utils/request.js');
const { isCloudReady } = require('../config/env.js');
const { SCENE, PRODUCT_STATUS, PAGE_SIZE } = require('../utils/constants.js');
const { MOCK_PRODUCTS } = require('../mock/mock-data.js');

// 本地 mock：场景排序 + 分页
function mockScene({ scene, brand, page, size }) {
  let arr = MOCK_PRODUCTS.slice();
  if (brand) arr = arr.filter((p) => p.brand === brand);
  switch (scene) {
    case SCENE.NEW:
      arr.sort((a, b) => (a.launchDate < b.launchDate ? 1 : -1));
      break;
    case SCENE.HOT:
      arr.sort((a, b) => b.salesCount - a.salesCount);
      break;
    case SCENE.STOCK:
      arr = arr.filter((p) => p.status !== PRODUCT_STATUS.SOLD_OUT && p.stock > 0);
      arr.sort((a, b) => a.stock - b.stock);
      break;
    case SCENE.REORDER:
      arr = arr.filter((p) => p.status === PRODUCT_STATUS.PRESALE || p.status === PRODUCT_STATUS.ON_SALE);
      break;
  }
  return paginate(arr, page, size);
}

function mockList({ brand, category, keyword, page, size }) {
  let arr = MOCK_PRODUCTS.slice();
  if (brand) arr = arr.filter((p) => p.brand === brand);
  if (category) arr = arr.filter((p) => p.category === category);
  if (keyword) {
    const kw = keyword.trim().toLowerCase();
    arr = arr.filter(
      (p) =>
        p.name.toLowerCase().includes(kw) ||
        p.sku.toLowerCase().includes(kw) ||
        (p.material || '').toLowerCase().includes(kw)
    );
  }
  return paginate(arr, page, size);
}

function paginate(arr, page, size) {
  const start = (page - 1) * size;
  const list = arr.slice(start, start + size);
  return { list, total: arr.length, hasMore: start + size < arr.length };
}

async function getSceneList(params = {}) {
  const { scene, brand = '', page = 1, size = PAGE_SIZE } = params;
  if (!isCloudReady) return mockScene({ scene, brand, page, size });
  try {
    return await callCloud('product', { action: 'sceneList', scene, brand, page, size });
  } catch (err) {
    if (isCloudNotReady(err)) return mockScene({ scene, brand, page, size });
    throw err;
  }
}

async function getProductList(params = {}) {
  const { brand = '', category = '', keyword = '', page = 1, size = PAGE_SIZE } = params;
  if (!isCloudReady) return mockList({ brand, category, keyword, page, size });
  try {
    return await callCloud('product', { action: 'list', brand, category, keyword, page, size });
  } catch (err) {
    if (isCloudNotReady(err)) return mockList({ brand, category, keyword, page, size });
    throw err;
  }
}

async function getProductDetail(id) {
  if (!isCloudReady) {
    return MOCK_PRODUCTS.find((p) => p._id === id) || MOCK_PRODUCTS[0];
  }
  try {
    return await callCloud('product', { action: 'detail', id });
  } catch (err) {
    if (isCloudNotReady(err)) return MOCK_PRODUCTS.find((p) => p._id === id) || MOCK_PRODUCTS[0];
    throw err;
  }
}

module.exports = {
  getSceneList,
  getProductList,
  getProductDetail
};
