'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  newState,
  toStockLevel,
  decorate,
  withFreshImageUrls
} = require('../cloudfunctions/product/product-view.js');

const TODAY = new Date(Date.UTC(2026, 11, 15));

function rawProduct(overrides = {}) {
  return {
    _id: 'p1',
    sku: 'TEST001',
    name: '测试款',
    brand: 'welover',
    category: '牛仔裤',
    categoryName: '牛仔裤',
    launchDate: '2026-04-09',
    status: 'on_sale',
    priceFen: 12345,
    stock: 4,
    incoming: 2,
    eta: '2026-12-20',
    ranks: { d7: 10, d15: 20, d30: 30 },
    rankWindowEnd: '2026-12-15',
    salesCount: 999,
    salesAmountFen: 888888,
    costFen: 5000,
    supplier: '内部供应商',
    visible: true,
    images: ['cloud://env-bucket/products/TEST001/01.webp'],
    ...overrides
  };
}

test('游客视图不包含价格、真实库存、销量、成本和供应商', () => {
  const view = decorate(rawProduct(), false, 'd7');
  for (const field of [
    'priceFen', 'stock', 'incoming', 'eta', 'salesCount', 'salesAmountFen',
    'costFen', 'supplier', 'visible'
  ]) {
    assert.equal(Object.prototype.hasOwnProperty.call(view, field), false, field);
  }
  assert.equal(view.stockLevel, 'tight');
  assert.equal(view.viewerApproved, false);
  assert.equal(view.hotRank, 10);
  assert.deepEqual(view.rankList.map((item) => item.rank), [10, 20, 30]);
  assert.equal(JSON.stringify(view).includes('999'), false);
  assert.equal(JSON.stringify(view).includes('内部供应商'), false);
});

test('审核通过视图才返回价格、非负可售库存和到货信息', () => {
  const view = decorate(rawProduct({ stock: -3 }), true);
  assert.equal(view.priceFen, 12345);
  assert.equal(view.stock, 0);
  assert.equal(view.incoming, 2);
  assert.equal(view.eta, '2026-12-20');
  assert.equal(view.viewerApproved, true);
});

test('新品按上架日期计算，上架当天为第 0 天，15 天边界正确', () => {
  const cases = [
    ['2026-12-15', 'new3'],
    ['2026-12-13', 'new3'],
    ['2026-12-12', 'new7'],
    ['2026-12-09', 'new7'],
    ['2026-12-08', 'new15'],
    ['2026-12-01', 'new15'],
    ['2026-11-30', 'over15'],
    ['2025-10-23', 'over15'],
    ['2026-12-16', 'upcoming']
  ];
  cases.forEach(([date, expected]) => {
    assert.equal(newState(date, TODAY).newTag, expected, date);
  });
});

test('非法上架日期不会被误判为新品', () => {
  assert.equal(newState('', TODAY).newTag, 'over15');
  assert.equal(newState('2026/12/15', TODAY).newTag, 'over15');
});

test('负库存和零库存均只向前端暴露 empty 档位', () => {
  assert.equal(toStockLevel(-1), 'empty');
  assert.equal(toStockLevel(0), 'empty');
  assert.equal(toStockLevel(1), 'tight');
  assert.equal(toStockLevel(20), 'tight');
  assert.equal(toStockLevel(21), 'enough');
});

test('临时图片地址按 fileID 批量换签，详情替换全部图片', async () => {
  const cloud = {
    async getTempFileURL({ fileList }) {
      return {
        fileList: fileList.map((fileID) => ({
          fileID,
          status: 0,
          tempFileURL: `https://temp.example/${fileID.split('/').pop()}`
        }))
      };
    }
  };
  const product = decorate(rawProduct({
    cover: 'cloud://env-bucket/products/TEST001/01.webp',
    images: [
      'cloud://env-bucket/products/TEST001/01.webp',
      'cloud://env-bucket/products/TEST001/02.webp'
    ]
  }), false);
  await withFreshImageUrls(cloud, [product], true);
  assert.match(product.cover, /^https:\/\/temp\.example\//);
  assert.equal(product.images.every((url) => url.startsWith('https://temp.example/')), true);
});
