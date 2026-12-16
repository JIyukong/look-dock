// 我的收藏
const favoriteSrv = require('../../services/favorite.js');

Page({
  data: {
    list: [],
    approved: false,
    loaded: false
  },

  onShow() {
    this.loadAll();
  },

  async loadAll() {
    const info = await getApp().refreshCustomer().catch(() => null);
    const approved = info ? info.status === 'approved' : getApp().isApproved();
    const list = await favoriteSrv.list().catch(() => []);
    this.setData({ approved, list: list || [], loaded: true });
  },

  goDetail(e) {
    wx.navigateTo({ url: `/packageScene/product-detail/index?id=${e.detail.id}` });
  },

  goHome() {
    wx.switchTab({ url: '/pages/index/index' });
  }
});
