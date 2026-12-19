'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const adminRoot = '../cloudfunctions/admin';
const { can } = require(`${adminRoot}/permissions`);
const { ACTION_PERMISSIONS } = require(`${adminRoot}/action-permissions`);
const {
  normalizeProductInput,
  normalizeFollowupInput,
  pageOptions,
  expectedVersion
} = require(`${adminRoot}/validation`);
const {
  customerView,
  productView,
  adminUserView,
  inquiryItemView
} = require(`${adminRoot}/views`);
const { safeDiff } = require(`${adminRoot}/audit`);
const { nextReviewStatus, review } = require(`${adminRoot}/services/customer`);
const { listAudit } = require(`${adminRoot}/services/system`);
const { assertOperatorFieldAccess, changedProductInput } = require(`${adminRoot}/services/product`);
const { trustedUid } = require(`${adminRoot}/identity`);
const { updateVersioned } = require(`${adminRoot}/db`);
const { getSummary, chinaDayStart } = require(`${adminRoot}/services/dashboard`);
const { AdminError } = require(`${adminRoot}/errors`);

test('action 必须显式映射，销售和运营权限隔离', () => {
  const actions = Object.keys(ACTION_PERMISSIONS);
  assert.ok(actions.includes('customer.review'));
  assert.ok(actions.includes('product.update'));
  assert.ok(actions.includes('share.revoke'));
  assert.equal(ACTION_PERMISSIONS['unknown.action'], undefined);

  assert.equal(can('owner', 'audit.read'), true);
  assert.equal(can('sales', 'customer.review'), true);
  assert.equal(can('sales', 'customer.phone.read'), true);
  assert.equal(can('sales', 'product.update'), false);
  assert.equal(can('sales', 'share.revoke'), false);
  assert.equal(can('operator', 'product.write'), true);
  assert.equal(can('operator', 'customer.read'), false);
  assert.equal(can('operator', 'audit.read'), false);
  assert.equal(can('unknown', 'dashboard.read'), false);
});

test('商品校验使用整数分，并保留部分更新与空日期语义', () => {
  assert.throws(() => normalizeProductInput({ priceFen: 199.9 }, false), /整数/);
  const patch = normalizeProductInput({ priceFen: 19990, eta: '', year: null }, false);
  assert.deepEqual(patch, { priceFen: 19990, eta: '', year: null });
  assert.equal(Object.hasOwn(patch, 'stock'), false);
  assert.equal(normalizeProductInput({ sku: '162k197054' }, false).sku, '162K197054');
  assert.throws(() => normalizeProductInput({ launchDate: '2026-02-30' }, false), /有效日期/);
  assert.throws(() => normalizeProductInput({ visible: 'true' }, false), /可见性/);
  assert.deepEqual(normalizeFollowupInput({ status: 'contacted' }), { status: 'contacted' });
  assert.throws(() => normalizeFollowupInput({ status: 'paid' }), /跟进状态/);
});

test('云存储 fileID 不按普通文本列表截断，超长或非 fileID 明确拒绝', () => {
  const fileID = `cloud://jingxin-1/example-bucket/products/162K197054/${'a'.repeat(90)}.webp`;
  assert.ok(fileID.length > 80);
  const input = normalizeProductInput({ images: [fileID], cover: fileID }, false);
  assert.deepEqual(input.images, [fileID]);
  assert.equal(input.cover, fileID);
  assert.throws(
    () => normalizeProductInput({ images: [`${fileID}${'b'.repeat(400)}`] }, false),
    /500 个字符/
  );
  assert.throws(() => normalizeProductInput({ images: ['https://example.com/a.webp'] }, false), /商品图片必须使用云存储 fileID/);
  assert.throws(() => normalizeProductInput({ cover: 123 }, false), /封面格式/);
});

test('分页和乐观锁版本有明确边界', () => {
  assert.deepEqual(pageOptions({ page: 0, pageSize: 999 }), {
    page: 1, pageSize: 50, skip: 0
  });
  assert.equal(expectedVersion(undefined), 1);
  assert.equal(expectedVersion('3'), 3);
  assert.throws(() => expectedVersion(0), AdminError);
});

test('管理视图不泄露 OpenID、完整手机号、成本、供应商或销量件数', () => {
  const internal = {
    _id: 'id',
    openid: 'wx-secret-openid',
    phone: '13812345678',
    authUid: 'auth-uid',
    costFen: 8800,
    supplier: '内部供应商',
    salesQty: 123,
    salesAmountFen: 45600,
    priceFen: 19900,
    stock: 8,
    role: 'owner'
  };
  const customer = customerView(internal);
  const product = productView(internal, true);
  const admin = adminUserView(internal);
  const item = inquiryItemView(internal);
  [customer, product, admin, item].forEach((view) => {
    const serialized = JSON.stringify(view);
    ['wx-secret-openid', '13812345678', 'auth-uid', 'costFen', 'supplier', 'salesQty', 'salesAmountFen']
      .forEach((secret) => assert.equal(serialized.includes(secret), false));
  });
  assert.equal(customer.phoneMasked, '138****5678');
  assert.equal(product.priceFen, 19900);
});

test('审计差异只允许业务字段，不记录手机号、OpenID 或密钥', () => {
  const diff = safeDiff({
    status: 'pending', phone: '13812345678', openid: 'openid', priceFen: 100
  }, {
    status: 'approved', phone: '13987654321', openid: 'other', priceFen: 200
  });
  const serialized = JSON.stringify(diff);
  assert.equal(serialized.includes('13812345678'), false);
  assert.equal(serialized.includes('openid'), false);
  assert.equal(diff.before.status, 'pending');
  assert.equal(diff.after.status, 'approved');
});

test('客户审核状态机：销售可审核，仅负责人可停用和恢复', () => {
  assert.equal(nextReviewStatus('pending', 'approve', undefined, 'sales'), 'approved');
  assert.equal(nextReviewStatus('pending', 'reject', undefined, 'sales'), 'rejected');
  assert.equal(nextReviewStatus('rejected', 'approve', undefined, 'sales'), 'approved');
  assert.throws(() => nextReviewStatus('approved', 'ban', undefined, 'sales'), /仅负责人/);
  assert.equal(nextReviewStatus('approved', 'ban', undefined, 'owner'), 'banned');
  assert.equal(nextReviewStatus('banned', 'restore', 'approved', 'owner'), 'approved');
  assert.throws(() => nextReviewStatus('banned', 'restore', 'approved', 'sales'), /仅负责人/);
  assert.throws(() => nextReviewStatus('approved', 'approve', undefined, 'owner'), /当前客户状态/);
});

test('客户审核业务动作使用 reviewAction，不覆盖云函数分发 action', async () => {
  const before = { _id: 'c1', status: 'pending', phone: '13812345678', version: 1 };
  const after = { ...before, status: 'approved', version: 2 };
  let reads = 0;
  let auditEntry = null;
  const db = {
    collection(name) {
      assert.equal(name, 'customers');
      return {
        doc() {
          return {
            async get() {
              reads += 1;
              return { data: reads === 1 ? before : after };
            }
          };
        },
        where() {
          return { async update() { return { updated: 1 }; } };
        }
      };
    }
  };
  const _ = {
    or: (...args) => ({ $or: args }),
    and: (...args) => ({ $and: args }),
    exists: (value) => ({ $exists: value })
  };
  const result = await review({
    db,
    _,
    admin: { _id: 'a1', role: 'owner' },
    now: new Date('2026-12-17T00:00:00Z'),
    event: { id: 'c1', version: 1, action: 'customer.review', reviewAction: 'approve' },
    writeAudit: async (entry) => { auditEntry = entry; }
  });
  assert.equal(result.customer.status, 'approved');
  assert.equal(auditEntry.action, 'customer.approve');
});

test('审计筛选使用 auditAction，保留顶层 action=audit.list 用于分发', async () => {
  let receivedWhere = null;
  const query = {
    where(where) { receivedWhere = where; return this; },
    orderBy() { return this; },
    skip() { return this; },
    limit() { return this; },
    async get() { return { data: [] }; }
  };
  const db = { collection() { return query; } };
  const _ = { and: (conditions) => ({ $and: conditions }) };
  const result = await listAudit({
    db,
    _,
    event: {
      action: 'audit.list',
      auditAction: 'phone.reveal',
      targetType: 'customer',
      page: 1,
      pageSize: 20
    }
  });
  assert.equal(result.list.length, 0);
  assert.deepEqual(receivedWhere, {
    $and: [{ action: 'phone.reveal' }, { targetType: 'customer' }]
  });
});

test('运营不能改价，也不能绕过 ETL 库存归属锁', () => {
  assert.throws(
    () => assertOperatorFieldAccess('operator', { stockSource: 'manual' }, { priceFen: 1 }),
    /批发价/
  );
  assert.throws(
    () => assertOperatorFieldAccess('operator', { stockSource: 'etl' }, { stock: 3 }),
    /同步任务/
  );
  assert.doesNotThrow(
    () => assertOperatorFieldAccess(
      'operator',
      { stockSource: 'etl', stock: 3, incoming: 0, eta: '' },
      { stock: 3, incoming: 0, eta: '' }
    ),
    '未实际改变 ETL 库存字段时不应误判为库存修改'
  );
  assert.throws(
    () => assertOperatorFieldAccess(
      'operator',
      { stockSource: 'etl', stock: 3, incoming: 0, eta: '' },
      { stock: 3, incoming: 1, eta: '' }
    ),
    /同步任务/
  );
  assert.doesNotThrow(
    () => assertOperatorFieldAccess('operator', { stockSource: 'manual' }, { stock: 3 })
  );
  assert.doesNotThrow(
    () => assertOperatorFieldAccess('owner', { stockSource: 'etl' }, { stock: 3, priceFen: 1 })
  );
});

test('商品整表保存只提交真实变化，避免无意义刷新价格和库存时效', () => {
  const before = {
    priceFen: 11500,
    minOrder: 1,
    stock: 4,
    incoming: 0,
    eta: '',
    images: ['cloud://a', 'cloud://b'],
    material: ''
  };
  const input = {
    priceFen: 11500,
    minOrder: 1,
    stock: 4,
    incoming: 0,
    eta: '',
    images: ['cloud://a', 'cloud://b'],
    material: '',
    name: '微喇牛仔裤'
  };
  assert.deepEqual(changedProductInput(before, input), { name: '微喇牛仔裤' });
  assert.deepEqual(changedProductInput(before, { priceFen: 12900, stock: 3 }), {
    priceFen: 12900,
    stock: 3
  });
  assert.deepEqual(changedProductInput(before, { material: null }), {});
});

test('可信 UID 必须来自等待后的身份结果，匿名或缺失身份拒绝', async () => {
  const uid = await trustedUid({ getUserInfo: async () => ({ uid: 'uid-1', isAnonymous: false }) });
  assert.equal(uid, 'uid-1');
  await assert.rejects(
    trustedUid({ getUserInfo: async () => ({ uid: 'anon', isAnonymous: true }) }),
    /管理员账号/
  );
  await assert.rejects(trustedUid({ getUserInfo: async () => null }), AdminError);
});

test('乐观锁更新写入新版本，版本冲突抛出 4090', async () => {
  let updateData;
  const db = {
    collection() {
      return {
        where() {
          return {
            async update({ data }) {
              updateData = data;
              return { updated: 1 };
            }
          };
        }
      };
    }
  };
  const _ = {
    or: (...args) => ({ $or: args }),
    and: (...args) => ({ $and: args })
  };
  const version = await updateVersioned(db, _, 'products', 'p1', 2, { name: '新款' });
  assert.equal(version, 3);
  assert.equal(updateData.version, 3);
  assert.equal(updateData.name, '新款');

  const conflictDb = {
    collection() {
      return {
        where() {
          return { async update() { return { updated: 0 }; } };
        },
        doc() {
          return { async get() { return { data: { _id: 'p1', version: 4 } }; } };
        }
      };
    }
  };
  await assert.rejects(
    updateVersioned(conflictDb, _, 'products', 'p1', 2, { name: '冲突' }),
    (error) => error.code === 4090
  );
});

test('工作台待联系 = 明确待联系 + 尚无跟进记录的意向单，不重复计数', async () => {
  const counts = [1, 2, 3, 4, 7, 6, 7, 8, 9, 10, 11, 6, 2, 1, 1, 0, 0];
  const db = {
    collection() {
      return {
        where() { return this; },
        async count() { return { total: counts.shift() }; },
        orderBy() { return this; },
        limit() { return this; },
        skip() { return this; },
        async get() { return { data: [] }; }
      };
    }
  };
  const _ = {
    lte: (value) => ({ lte: value }),
    lt: (value) => ({ lt: value }),
    gt: (value) => ({ gt: value }),
    gte: (value) => ({ gte: value }),
    exists: (value) => ({ exists: value }),
    or: (value) => ({ or: value })
  };
  const summary = await getSummary({ db, _, now: new Date('2026-12-17T02:00:00.000Z') });
  assert.equal(summary.inquiries.total, 10);
  assert.equal(summary.inquiries.unrecorded, 4);
  assert.equal(summary.inquiries.toContact, 6);
  assert.equal(summary.products.hidden, 1);
});

test('中国时区自然日起点固定为 UTC 前一日 16:00', () => {
  const start = chinaDayStart(new Date('2026-12-17T02:00:00.000Z'));
  assert.equal(start.toISOString(), '2026-12-16T16:00:00.000Z');
});
