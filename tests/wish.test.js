'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const originalLoad = Module._load;
const state = {
  openid: 'owner-openid',
  customer: { phone: '13800138000', status: 'approved' },
  wishes: [],
  products: {}
};

function queryResult(records) {
  return {
    limit() {
      return { async get() { return { data: records }; } };
    },
    async get() { return { data: records }; }
  };
}

const db = {
  serverDate() { return 'SERVER_DATE'; },
  collection(name) {
    if (name === 'customers') {
      return {
        where(query) {
          assert.equal(query.openid, state.openid);
          return queryResult(state.customer ? [{ _id: 'customer1', ...state.customer }] : []);
        }
      };
    }

    if (name === 'products') {
      return {
        doc(id) {
          return {
            async get() {
              if (!state.products[id]) throw new Error('not found');
              return { data: state.products[id] };
            }
          };
        }
      };
    }

    assert.equal(name, 'wish_list');
    return {
      where(query) {
        if (query.openid) {
          return queryResult(state.wishes.filter((item) => item.openid === query.openid));
        }
        if (query.shareId) {
          return queryResult(state.wishes.filter((item) => item.shareId === query.shareId));
        }
        throw new Error('unexpected where query');
      },
      doc(id) {
        return {
          async update({ data }) {
            const wish = state.wishes.find((item) => item._id === id);
            assert.ok(wish, '待更新意向单必须存在');
            Object.assign(wish, structuredClone(data));
            return { updated: 1 };
          }
        };
      },
      async add({ data }) {
        const wish = { _id: `wish-${state.wishes.length + 1}`, ...structuredClone(data) };
        state.wishes.push(wish);
        return { _id: wish._id };
      }
    };
  }
};

const cloud = {
  DYNAMIC_CURRENT_ENV: 'test-env',
  init() {},
  database() { return db; },
  getWXContext() { return { OPENID: state.openid }; },
  async getTempFileURL({ fileList }) {
    return {
      fileList: fileList.map((fileID, index) => ({
        fileID,
        status: 0,
        tempFileURL: `https://temp.example/${index}.jpg`
      }))
    };
  }
};

Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'wx-server-sdk') return cloud;
  return originalLoad.call(this, request, parent, isMain);
};
const wish = require('../cloudfunctions/wish/index.js');
Module._load = originalLoad;

const sampleItem = {
  wishId: 'p1_蓝_M',
  productId: 'p1',
  sku: 'SKU-1',
  name: '测试款',
  cover: 'cloud://bucket/cover.jpg',
  color: '蓝',
  size: 'M',
  qty: 2,
  minOrder: 1
};

test.beforeEach(() => {
  state.openid = 'owner-openid';
  state.customer = { phone: '13800138000', status: 'approved' };
  state.wishes = [{ _id: 'wish1', openid: 'owner-openid', items: [structuredClone(sampleItem)] }];
  state.products = {
    p1: {
      _id: 'p1',
      sku: 'SKU-1',
      name: '测试款',
      visible: true,
      status: 'on_sale',
      stock: 0,
      incoming: 1,
      minOrder: 1,
      colors: ['蓝'],
      sizes: ['M'],
      cover: 'cloud://bucket/cover.jpg'
    },
    p2: {
      _id: 'p2',
      sku: 'SKU-2',
      name: '无货测试款',
      visible: true,
      status: 'on_sale',
      stock: 0,
      incoming: 0,
      minOrder: 1,
      colors: ['蓝'],
      sizes: ['M']
    }
  };
});

test('分享快照使用随机 shareId，销售只读打开且看不到完整手机号', async () => {
  const created = await wish.main({ action: 'createShare' });
  assert.equal(created.code, 0);
  assert.match(created.data.shareId, /^[a-f0-9]{24}$/);
  assert.equal(created.data.phoneMasked, '138****8000');
  assert.equal(state.wishes[0].sharedItems.length, 1);

  state.openid = 'sales-openid';
  const opened = await wish.main({ action: 'getShared', shareId: created.data.shareId });
  assert.equal(opened.code, 0);
  assert.equal(opened.data.list[0].sku, 'SKU-1');
  assert.equal(opened.data.phoneMasked, '138****8000');
  assert.equal(JSON.stringify(opened).includes('13800138000'), false);
});

test('清单未变化时复用 shareId，清单变化后生成新快照', async () => {
  const first = await wish.main({ action: 'createShare' });
  const repeated = await wish.main({ action: 'createShare' });
  assert.equal(repeated.code, 0);
  assert.equal(repeated.data.shareId, first.data.shareId);

  // 临时签名封面变化不属于清单业务变化，不应使已发出的卡片失效。
  state.wishes[0].items[0].cover = 'https://temp.example/resigned-cover.jpg';
  const resigned = await wish.main({ action: 'createShare' });
  assert.equal(resigned.code, 0);
  assert.equal(resigned.data.shareId, first.data.shareId);

  state.wishes[0].items[0].qty = 3;
  const changed = await wish.main({ action: 'createShare' });
  assert.equal(changed.code, 0);
  assert.notEqual(changed.data.shareId, first.data.shareId);
  assert.equal(state.wishes[0].sharedItems[0].qty, 3);
});

test('非法 shareId 和清空后的快照不能读取', async () => {
  const invalid = await wish.main({ action: 'getShared', shareId: '../../etc' });
  assert.equal(invalid.code, 4001);

  const created = await wish.main({ action: 'createShare' });
  await wish.main({ action: 'clear' });
  const opened = await wish.main({ action: 'getShared', shareId: created.data.shareId });
  assert.equal(opened.code, 4040);
});

test('零库存但有待入库可报意向，服务端快照不保存价格或销量', async () => {
  const added = await wish.main({
    action: 'add',
    item: { productId: 'p1', color: '蓝', size: 'M', qty: 1 }
  });
  assert.equal(added.code, 0);
  const saved = state.wishes[0].items.find((item) => item.productId === 'p1');
  assert.equal(saved.qty, 1);
  assert.equal(Object.hasOwn(saved, 'priceFen'), false);
  assert.equal(Object.hasOwn(saved, 'salesCount'), false);

  const rejected = await wish.main({
    action: 'add',
    item: { productId: 'p2', color: '蓝', size: 'M', qty: 1 }
  });
  assert.equal(rejected.code, 4090);
});
