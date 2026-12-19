'use strict';

const { unauthorized, forbidden } = require('./errors');
const { getOne } = require('./db');

async function trustedUid(auth) {
  let info;
  try {
    info = await auth.getUserInfo() || {};
  } catch (error) {
    throw unauthorized('无法确认登录状态，请重新登录');
  }
  const uid = typeof info.uid === 'string' ? info.uid.trim() : '';
  if (!uid || info.isAnonymous) throw unauthorized('请使用管理员账号登录');
  return uid;
}

async function loadAdmin(db, authUid) {
  const admin = await getOne(db, 'admin_users', { authUid });
  if (!admin) throw forbidden('该账号不是后台管理员');
  if (admin.status !== 'active') throw forbidden('管理员账号已停用');
  return admin;
}

module.exports = { trustedUid, loadAdmin };
