'use strict';

const ROLES = ['owner', 'sales', 'operator'];

const ROLE_PERMISSIONS = {
  owner: ['*'],
  sales: [
    'dashboard.read',
    'customer.read',
    'customer.phone.read',
    'customer.review',
    'product.read',
    'inquiry.read',
    'inquiry.follow'
  ],
  operator: [
    'dashboard.read',
    'product.read',
    'product.write',
    'product.visibility',
    'sync.read'
  ]
};

function can(role, permission) {
  if (!ROLE_PERMISSIONS[role]) return false;
  return ROLE_PERMISSIONS[role].includes('*') || ROLE_PERMISSIONS[role].includes(permission);
}

module.exports = { ROLES, ROLE_PERMISSIONS, can };
