'use strict';

class AdminError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'AdminError';
    this.code = code;
  }
}

function badRequest(message) {
  return new AdminError(4001, message);
}

function notFound(message) {
  return new AdminError(4040, message);
}

function conflict(message) {
  return new AdminError(4090, message);
}

function forbidden(message) {
  return new AdminError(4031, message || '没有执行该操作的权限');
}

function unauthorized(message) {
  return new AdminError(4011, message || '登录态已失效，请重新登录');
}

module.exports = { AdminError, badRequest, notFound, conflict, forbidden, unauthorized };
