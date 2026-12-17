// app.js —— 全局入口：云开发初始化、全局客户态
const { ENV_ID, isCloudReady } = require('./config/env.js');
const auth = require('./utils/auth.js');

App({
  globalData: {
    cloudReady: isCloudReady, // 云环境是否已配置（未配置时页面走 mock，不白屏）
    openid: '',
    customerInfo: null // { status, phoneMasked, phoneVerified, avatarUrl, ... }
  },

  onLaunch() {
    if (!isCloudReady) {
      console.warn('[占位提示] 尚未配置云开发环境 ID，请在 miniprogram/config/env.js 填入真实 ENV_ID。当前页面使用本地 mock 数据预览。');
      return;
    }
    if (!wx.cloud) {
      console.error('当前基础库不支持云开发，请升级微信基础库（具体版本以官方文档核实）');
      return;
    }
    wx.cloud.init({
      env: ENV_ID
    });
    // 静默登录（不阻塞首页渲染，登录结果异步写入 globalData）
    auth.silentLogin().then((openid) => {
      this.globalData.openid = openid || '';
    }).catch((err) => {
      console.error('静默登录失败：', err);
    });
  },

  // 全局读取客户态（页面 onShow 时调用，保证审核状态及时刷新）
  async refreshCustomer() {
    if (!isCloudReady) return this.globalData.customerInfo;
    const info = await auth.fetchCustomer();
    this.globalData.customerInfo = info;
    return info;
  },

  // 是否已审核通过（控制价格/库存等敏感字段展示）
  isApproved() {
    return this.globalData.customerInfo && this.globalData.customerInfo.status === 'approved';
  }
});
