// services/product.js —— 商品/场景查询服务（云端走云函数，未配置走 mock）
const { callCloud, isCloudNotReady } = require('../utils/request.js');
const { isCloudReady } = require('../config/env.js');
const { SCENE, PRODUCT_STATUS, PAGE_SIZE } = require('../utils/constants.js');
const { MOCK_PRODUCTS } = require('../mock/mock-data.js');

function launchAgeDays(launchDate) {
  const matched = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(launchDate || ''));
  if (!matched) return null;
  const [, year, month, day] = matched.map(Number);
  const launch = Date.UTC(year, month - 1, day);
  const now = new Date(Date.now() + 8 * 60 * 60 * 1000);
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.floor((today - launch) / 86400000);
}

// 本地 mock：场景排序 + 分页；口径必须与云函数一致，不能把旧款伪装成新品。
function mockScene({ scene, brand, period = 'd7', page, size }) {
  let arr = MOCK_PRODUCTS.slice();
  if (brand) arr = arr.filter((p) => p.brand === brand);
  switch (scene) {
    case SCENE.NEW:
      arr = arr.filter((p) => {
        const age = launchAgeDays(p.launchDate);
        return age !== null && age >= 0 && age <= 14;
      });
      arr.sort((a, b) => (a.launchDate < b.launchDate ? 1 : -1));
      break;
    case SCENE.HOT: {
      arr = arr.filter((p) => p.ranks && p.ranks[period] > 0);
      arr.sort((a, b) => a.ranks[period] - b.ranks[period]);
      break;
    }
    case SCENE.STOCK:
      arr = arr.filter((p) => p.status !== PRODUCT_STATUS.SOLD_OUT && p.stockLevel !== 'empty');
      break;
    case SCENE.REORDER:
      // 兜底数据不含真实 incoming；只有明确预售或带待入库数的款才能进入翻单场景。
      arr = arr.filter((p) => p.status === PRODUCT_STATUS.PRESALE || Number(p.incoming) > 0);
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
  const { scene, brand = '', period = 'd7', page = 1, size = PAGE_SIZE } = params;
  if (!isCloudReady) return mockScene({ scene, brand, period, page, size });
  try {
    return await callCloud('product', { action: 'sceneList', scene, brand, period, page, size });
  } catch (err) {
    if (isCloudNotReady(err)) return mockScene({ scene, brand, period, page, size });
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

function findMockDetail(id) {
  const product = MOCK_PRODUCTS.find((p) => p._id === id || p.sku === id);
  if (!product) throw new Error('商品不存在');
  return product;
}

async function getProductDetail(id) {
  if (!isCloudReady) return findMockDetail(id);
  try {
    return await callCloud('product', { action: 'detail', id });
  } catch (err) {
    if (isCloudNotReady(err)) return findMockDetail(id);
    throw err;
  }
}

module.exports = {
  getSceneList,
  getProductList,
  getProductDetail
};
