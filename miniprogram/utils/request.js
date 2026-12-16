// utils/request.js —— 云函数调用统一封装
const { isCloudReady } = require('../config/env.js');

class CloudNotReadyError extends Error {
  constructor() {
    super('CLOUD_NOT_READY');
    this.code = 'CLOUD_NOT_READY';
  }
}

/**
 * 调用云函数
 * @param {string} name 云函数名
 * @param {object} data 入参
 * @returns {Promise<any>} 云函数 result
 */
function callCloud(name, data = {}) {
  if (!isCloudReady) {
    return Promise.reject(new CloudNotReadyError());
  }
  return wx.cloud
    .callFunction({ name, data })
    .then((res) => {
      if (res.result && res.result.code !== undefined && res.result.code !== 0) {
        const err = new Error(res.result.message || '服务异常');
        err.code = res.result.code;
        throw err;
      }
      return res.result ? res.result.data : res.result;
    });
}

// 判断是否为"云未配置"错误，页面据此降级到 mock
function isCloudNotReady(err) {
  return err && err.code === 'CLOUD_NOT_READY';
}

module.exports = {
  callCloud,
  isCloudNotReady,
  CloudNotReadyError
};
