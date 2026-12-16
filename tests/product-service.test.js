const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

const servicePath = path.join(__dirname, '..', 'miniprogram', 'services', 'product.js');
const originalLoad = Module._load;

// 强制走“云端不可用 -> 本地只读兜底”分支，直接执行真实 service 代码。
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === '../utils/request.js' && parent && parent.filename === servicePath) {
    return {
      callCloud: async () => {
        throw new Error('forced mock fallback');
      },
      isCloudNotReady: () => true
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const productService = require(servicePath);
Module._load = originalLoad;

test('本地兜底热销榜可按 d7/d15/d30 真实名次排序，不引用未定义 params', async () => {
  const expected = {
    d7: ['164S198170', '162K197054'],
    d15: ['164S198170', '162K197054'],
    d30: ['164S198170', '162K197054']
  };

  for (const period of Object.keys(expected)) {
    const result = await productService.getSceneList({ scene: 'hot', period, page: 1, size: 10 });
    assert.deepEqual(result.list.map((item) => item.sku), expected[period]);
    assert.equal(result.list[0].ranks[period], period === 'd7' ? 52 : period === 'd15' ? 58 : 71);
    assert.equal(Object.hasOwn(result.list[0], 'priceFen'), false);
    assert.equal(Object.hasOwn(result.list[0], 'stock'), false);
  }
});

test('本地兜底新款和翻单场景不把旧款或普通在售款误放入口', async () => {
  const fresh = await productService.getSceneList({ scene: 'new', page: 1, size: 10 });
  assert.deepEqual(fresh.list, []);

  const reorder = await productService.getSceneList({ scene: 'reorder', page: 1, size: 10 });
  assert.deepEqual(reorder.list, []);

  const stock = await productService.getSceneList({ scene: 'stock', page: 1, size: 10 });
  assert.deepEqual(stock.list.map((item) => item.sku), ['162K197054']);
});

test('本地兜底详情支持款号查询，未知款号明确报错', async () => {
  const detail = await productService.getProductDetail('162K197054');
  assert.equal(detail.sku, '162K197054');
  await assert.rejects(() => productService.getProductDetail('NOT-EXIST'), /商品不存在/);
});
