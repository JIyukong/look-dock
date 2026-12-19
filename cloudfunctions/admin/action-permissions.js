'use strict';

// 每个 action 必须显式映射；未登记的 action 一律拒绝。
const ACTION_PERMISSIONS = Object.freeze({
  'auth.getCurrentAdmin': null,

  'dashboard.getSummary': 'dashboard.read',

  'customer.list': 'customer.read',
  'customer.get': 'customer.read',
  'customer.revealPhone': 'customer.phone.read',
  'customer.review': 'customer.review',

  'product.list': 'product.read',
  'product.get': 'product.read',
  'product.previewCustomerView': 'product.read',
  'product.create': 'product.write',
  'product.update': 'product.write',
  'product.setVisibility': 'product.visibility',

  'inquiry.list': 'inquiry.read',
  'inquiry.get': 'inquiry.read',
  'inquiry.updateFollowup': 'inquiry.follow',
  'share.list': 'inquiry.read',
  'share.get': 'inquiry.read',
  'share.revoke': 'inquiry.share.revoke',

  'audit.list': 'audit.read',
  'adminUser.list': 'adminUser.manage',
  'adminUser.update': 'adminUser.manage',
  'syncBatch.list': 'sync.read',
  'syncBatch.get': 'sync.read'
});

module.exports = { ACTION_PERMISSIONS };
