'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const originalLoad = Module._load;
const state = {
  openid: 'test-openid',
  customers: [],
  phoneResult: null,
  phoneError: null
};

function applyUpdate(record, data) {
  Object.keys(data).forEach((key) => {
    const value = data[key];
    if (value && value.__remove === true) delete record[key];
    else record[key] = value;
  });
}

const db = {
  command: {
    remove() {
      return { __remove: true };
    }
  },
  serverDate() {
    return 'SERVER_DATE';
  },
  collection(name) {
    assert.equal(name, 'customers');
    return {
      where(query) {
        assert.equal(query.openid, state.openid);
        return {
          limit() {
            return {
              async get() {
                return { data: state.customers.filter((item) => item.openid === query.openid) };
              }
            };
          }
        };
      },
      doc(id) {
        return {
          async update({ data }) {
            const record = state.customers.find((item) => item._id === id);
            assert.ok(record, '待更新客户必须存在');
            applyUpdate(record, data);
            return { updated: 1 };
          }
        };
      },
      async add({ data }) {
        const record = { _id: `customer-${state.customers.length + 1}`, ...data };
        state.customers.push(record);
        return { _id: record._id };
      }
    };
  }
};

const cloud = {
  DYNAMIC_CURRENT_ENV: 'test-env',
  init() {},
  database() {
    return db;
  },
  getWXContext() {
    return { OPENID: state.openid };
  },
  async getTempFileURL() {
    return { fileList: [] };
  },
  openapi: {
    phonenumber: {
      async getPhoneNumber() {
        if (state.phoneError) throw state.phoneError;
        return state.phoneResult;
      }
    }
  }
};

Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'wx-server-sdk') return cloud;
  return originalLoad.call(this, request, parent, isMain);
};
const customer = require('../cloudfunctions/customer/index.js');
Module._load = originalLoad;

test.beforeEach(() => {
  state.openid = 'test-openid';
  state.customers = [];
  state.phoneResult = { phoneInfo: { purePhoneNumber: '13800138000' } };
  state.phoneError = null;
});

test('缺少微信 OPENID 时拒绝管理端注册调用', async () => {
  state.openid = '';
  const result = await customer.main({ action: 'getCurrent' });
  assert.equal(result.code, 4011);
});

test('未明确同意隐私指引时不写客户档案', async () => {
  const result = await customer.main({ action: 'register', form: { phone: '13800138000' } });
  assert.equal(result.code, 4001);
  assert.equal(state.customers.length, 0);
});

test('新客户手动手机号注册为 pending，新增数据不包含 remove 指令', async () => {
  const result = await customer.main({
    action: 'register',
    form: { phone: '+86 138-0013-8000', privacyAgreed: true }
  });
  assert.equal(result.code, 0);
  assert.equal(result.data.status, 'pending');
  assert.equal(result.data.phoneMasked, '138****8000');
  assert.equal(Object.prototype.hasOwnProperty.call(result.data, 'phone'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(result.data, 'openid'), false);
  assert.equal(state.customers.length, 1);
  assert.equal(state.customers[0].phone, '13800138000');
  assert.equal(state.customers[0].approvalType, 'manual');
  assert.equal(JSON.stringify(state.customers[0]).includes('__remove'), false);
});

test('已通过客户更新资料后仍保持 approved，并清理旧版门店字段', async () => {
  state.customers.push({
    _id: 'old-customer',
    openid: state.openid,
    status: 'approved',
    shopName: '旧门店',
    contactName: '旧联系人',
    address: '旧地址',
    phone: '13900139000'
  });
  const result = await customer.main({
    action: 'register',
    form: { phone: '13800138000', privacyAgreed: true }
  });
  assert.equal(result.code, 0);
  assert.equal(result.data.status, 'approved');
  assert.equal(state.customers[0].phone, '13800138000');
  for (const field of ['shopName', 'contactName', 'address', 'remark', 'unionid']) {
    assert.equal(Object.prototype.hasOwnProperty.call(state.customers[0], field), false, field);
  }
});

test('封禁客户不能通过重新提交覆盖状态', async () => {
  state.customers.push({ _id: 'banned', openid: state.openid, status: 'banned', phone: '13900139000' });
  const result = await customer.main({
    action: 'register',
    form: { phone: '13800138000', privacyAgreed: true }
  });
  assert.equal(result.code, 4031);
  assert.equal(state.customers[0].status, 'banned');
  assert.equal(state.customers[0].phone, '13900139000');
});

test('微信手机号 code 换号成功后标记 phoneVerified', async () => {
  const result = await customer.main({
    action: 'register',
    form: { phoneCode: 'test-code', privacyAgreed: true }
  });
  assert.equal(result.code, 0);
  assert.equal(result.data.phoneVerified, true);
  assert.equal(state.customers[0].phone, '13800138000');
});

test('微信手机号换号失败时返回可理解错误，不创建档案', async () => {
  state.phoneError = new Error('invalid code');
  const result = await customer.main({
    action: 'register',
    form: { phoneCode: 'bad-code', privacyAgreed: true }
  });
  assert.equal(result.code, 4002);
  assert.equal(state.customers.length, 0);
});
