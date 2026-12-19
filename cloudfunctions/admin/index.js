'use strict';

const { randomUUID } = require('crypto');
const cloud = require('wx-server-sdk');
const tcb = require('@cloudbase/node-sdk');

const { ACTION_PERMISSIONS } = require('./action-permissions');
const { can } = require('./permissions');
const { AdminError, forbidden } = require('./errors');
const { trustedUid, loadAdmin } = require('./identity');
const { writeAudit } = require('./audit');
const customer = require('./services/customer');
const product = require('./services/product');
const dashboard = require('./services/dashboard');
const inquiry = require('./services/inquiry');
const share = require('./services/share');
const system = require('./services/system');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const ENV_ID = process.env.TCB_ENV
  || process.env.CLOUDBASE_ENV_ID
  || process.env.SCF_NAMESPACE
  || 'jingxin-1-d6g7y0fil6624f129';
const identityApp = tcb.init({ env: ENV_ID });

const handlers = {
  'auth.getCurrentAdmin': system.getCurrentAdmin,
  'dashboard.getSummary': dashboard.getSummary,

  'customer.list': customer.list,
  'customer.get': customer.detail,
  'customer.revealPhone': customer.revealPhone,
  'customer.review': customer.review,

  'product.list': product.list,
  'product.get': product.get,
  'product.create': product.create,
  'product.update': product.update,
  'product.setVisibility': product.setVisibility,
  'product.previewCustomerView': product.previewCustomerView,

  'inquiry.list': inquiry.list,
  'inquiry.get': inquiry.get,
  'inquiry.updateFollowup': inquiry.updateFollowup,
  'share.list': share.list,
  'share.get': share.get,
  'share.revoke': share.revoke,

  'audit.list': system.listAudit,
  'adminUser.list': system.listAdmins,
  'adminUser.update': system.updateAdmin,
  'syncBatch.list': system.listSyncBatches,
  'syncBatch.get': system.getSyncBatch
};

function safeRequestId(context) {
  const value = context && (context.request_id || context.requestId);
  return typeof value === 'string' && value ? value.slice(0, 80) : randomUUID();
}

exports.main = async (event = {}, context = {}) => {
  const requestId = safeRequestId(context);
  const action = typeof event.action === 'string' ? event.action.slice(0, 80) : '';
  const base = { code: 0, message: 'ok', data: null, requestId };

  try {
    if (!Object.prototype.hasOwnProperty.call(ACTION_PERMISSIONS, action)) {
      throw new AdminError(4004, '未知管理操作');
    }

    const uid = await trustedUid(identityApp.auth());
    const admin = await loadAdmin(db, uid);
    const permission = ACTION_PERMISSIONS[action];
    if (permission && !can(admin.role, permission)) {
      await writeAudit(db, {
        actorId: admin._id,
        actorName: admin.name || '',
        action: `${action}.denied`,
        targetType: 'permission',
        targetId: action,
        result: 'denied',
        requestId,
        now: new Date()
      }).catch((error) => {
        console.error('denied audit failed', error.errCode || error.code || 'unknown');
      });
      throw forbidden();
    }

    const now = new Date();
    const ctx = {
      event,
      context,
      action,
      requestId,
      cloud,
      db,
      _,
      admin,
      now,
      writeAudit: (entry) => writeAudit(db, {
        actorId: admin._id,
        actorName: admin.name || '',
        requestId,
        now,
        ...entry
      })
    };

    const data = await handlers[action](ctx);
    return { ...base, data };
  } catch (error) {
    if (error instanceof AdminError) {
      return {
        code: error.code,
        message: error.message,
        data: null,
        requestId
      };
    }
    console.error('admin action failed', {
      action,
      requestId,
      code: error.errCode || error.code || 'INTERNAL_ERROR'
    });
    return {
      code: 5000,
      message: '后台服务暂时不可用，请稍后重试',
      data: null,
      requestId
    };
  }
};
