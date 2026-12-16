// 我的收藏
const favoriteSrv = require('../../services/favorite.js');

Page({
  data: {
    list: [],
    approved: false,
    loaded: false
  },

  onShow() {
    this.setData({ approved: getApp().isApproved() });
    this.load();
  },

  async load() {
    const list = await favoriteSrv.list().catch(() => []);
    this.setData({ list: list || [], loaded: true });
  },

  goDetail(e) {
    wx.navigateTo({ url: `/packageScene/product-detail/index?id=${e.detail.id}` });
  },

  goHome() {
    wx.switchTab({ url: '/pages/index/index' });
  }
});
