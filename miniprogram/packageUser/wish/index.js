// 意向单：汇总报货清单，复制文案或转发销售（不锁库存、不产生交易）
const wishSrv = require('../../services/wish.js');

Page({
  data: {
    list: [],
    shopName: '',
    shareText: ''
  },

  onShow() {
    this.load();
  },

  async load() {
    const list = await wishSrv.list().catch(() => []);
    const customer = getApp().globalData.customerInfo || {};
    const shareText = wishSrv.buildShareText(list, customer.shopName);
    this.setData({ list: list || [], shopName: customer.shopName || '', shareText });
  },

  async onRemove(e) {
    const wishId = e.currentTarget.dataset.id;
    const list = await wishSrv.removeItem(wishId).catch(() => this.data.list);
    const shareText = wishSrv.buildShareText(list, this.data.shopName);
    this.setData({ list, shareText });
  },

  onClear() {
    if (!this.data.list.length) return;
    wx.showModal({
      title: '清空意向单',
      content: '确定清空全部报货款吗？',
      success: async (r) => {
        if (r.confirm) {
          await wishSrv.clear();
          this.setData({ list: [], shareText: '' });
        }
      }
    });
  },

  onCopy() {
    if (!this.data.shareText) return;
    // 首次调用时由微信展示官方隐私授权弹窗；未同意或复制失败时可改用微信转发
    wx.setClipboardData({
      data: this.data.shareText,
      success: () => wx.showToast({ title: '清单已复制，发给销售吧', icon: 'none' }),
      fail: () => wx.showToast({ title: '复制未完成，可改用转发清单', icon: 'none' })
    });
  },

  goHome() {
    wx.switchTab({ url: '/pages/index/index' });
  },

  // 一键转发销售（自然分享，无强制、无诱导）
  onShareAppMessage() {
    return {
      title: `报货清单（${this.data.list.length} 款）请销售确认`,
      path: '/pages/index/index'
    };
  }
});
