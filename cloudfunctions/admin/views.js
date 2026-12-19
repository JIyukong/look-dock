'use strict';

function maskPhone(phone) {
  const value = String(phone || '');
  return value.length === 11 ? `${value.slice(0, 3)}****${value.slice(-4)}` : '';
}

function pick(record, fields) {
  const out = {};
  fields.forEach((field) => {
    if (record[field] !== undefined) out[field] = record[field];
  });
  return out;
}

function customerView(record) {
  if (!record) return null;
  return {
    ...pick(record, [
      '_id', 'status', 'phoneVerified', 'phoneUpdatedAt', 'avatarFileID',
      'approvalType', 'reviewedAt', 'reviewedBy', 'statusChangedAt',
      'createdAt', 'updatedAt'
    ]),
    phoneMasked: maskPhone(record.phone),
    version: Number(record.version) || 1
  };
}

function productView(record, includeDetails) {
  if (!record) return null;
  const fields = [
    '_id', 'sku', 'name', 'brand', 'category', 'categoryName', 'year', 'season',
    'cover', 'status', 'visible', 'priceFen', 'minOrder', 'stock', 'incoming',
    'eta', 'launchDate', 'colors', 'sizes', 'ranks', 'rankWindowEnd',
    'stockSource', 'stockUpdatedAt', 'rankUpdatedAt', 'priceUpdatedAt',
    'dataWarnings', 'createdAt', 'updatedAt'
  ];
  if (includeDetails) fields.push('images', 'material', 'sellingPoint', 'afterSales');
  return {
    ...pick(record, fields),
    version: Number(record.version) || 1
  };
}

function auditView(record) {
  return pick(record, [
    '_id', 'actorId', 'actorName', 'action', 'targetType', 'targetId',
    'result', 'requestId', 'diff', 'reasonCode', 'createdAt'
  ]);
}

function adminUserView(record) {
  return {
    ...pick(record, ['_id', 'name', 'role', 'status', 'lastLoginAt', 'createdAt', 'updatedAt']),
    version: Number(record.version) || 1
  };
}

function syncBatchView(record, includeDetails) {
  const fields = ['_id', 'type', 'status', 'dataDate', 'startedAt', 'finishedAt', 'triggeredBy', 'stats', 'createdAt'];
  if (includeDetails) fields.push('idempotencyKey', 'errorSummary');
  return pick(record, fields);
}

function inquiryItemView(item) {
  return pick(item, [
    'wishId', 'productId', 'sku', 'name', 'cover', 'brand',
    'color', 'size', 'qty', 'minOrder', 'addedAt'
  ]);
}

function shareView(record, includeItems) {
  const fields = ['_id', 'shareId', 'wishListId', 'customerId', 'phoneMasked', 'status', 'createdAt', 'revokedAt', 'expiresAt'];
  if (includeItems) fields.push('items');
  return pick(record, fields);
}

module.exports = {
  maskPhone,
  pick,
  customerView,
  productView,
  auditView,
  adminUserView,
  syncBatchView,
  inquiryItemView,
  shareView
};
