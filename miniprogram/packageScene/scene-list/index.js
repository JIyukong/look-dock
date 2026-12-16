// 通用场景列表：新款/爆款/库存/翻单 复用
const productSrv = require('../../services/product.js');
const { SCENE_META, PAGE_SIZE } = require('../../utils/constants.js');

Page({
  data: {
    scene: '',
    brand: '',
    period: 'd7',
    periods: [
      { key: 'd7', name: '近7天' },
      { key: 'd15', name: '近15天' },
      { key: 'd30', name: '近30天' }
    ],
    title: '',
    list: [],
    page: 1,
    size: PAGE_SIZE,
    hasMore: true,
    loading: false,
    approved: false
  },

  onLoad(options) {
    const scene = options.scene || 'new';
    const brand = options.brand || '';
    const period = options.period || 'd7';
    const meta = SCENE_META[scene] || SCENE_META.new;
    wx.setNavigationBarTitle({ title: meta.title });
    this.setData({ scene, brand, period, title: meta.title, approved: getApp().isApproved() });
    this._skipNextShowRefresh = true;
    this.loadFirst();
  },

  onShow() {
    if (this._skipNextShowRefresh) {
      this._skipNextShowRefresh = false;
      return;
    }
    this.refreshApproval();
  },

  async refreshApproval() {
    try {
      const info = await getApp().refreshCustomer();
      const approved = !!(info && info.status === 'approved');
      if (approved === this.data.approved) return;
      if (!approved) this.setData({ approved: false });
      await this.loadFirst();
    } catch (err) {
      console.error('刷新审核状态失败：', err);
    }
  },

  async loadFirst() {
    this.setData({ list: [], page: 1, hasMore: true });
    await this.loadList();
  },

  async loadList() {
    if (this.data.loading) return;
    this.setData({ loading: true });
    try {
      const res = await productSrv.getSceneList({
        scene: this.data.scene,
        brand: this.data.brand,
        period: this.data.period,
        page: this.data.page,
        size: this.data.size
      });
      const merged = this.data.page === 1 ? res.list : this.data.list.concat(res.list || []);
      this.setData({
        list: merged,
        hasMore: res.hasMore,
        approved: !!res.approved,
        loading: false
      });
    } catch (err) {
      console.error('场景列表加载失败：', err);
      this.setData({ loading: false });
      wx.showToast({ title: '加载失败', icon: 'none' });
    }
  },

  switchPeriod(e) {
    const period = e.currentTarget.dataset.period;
    if (!period || period === this.data.period) return;
    this.setData({ period }, () => this.loadFirst());
  },

  onReachBottom() {
    if (this.data.hasMore && !this.data.loading) {
      this.setData({ page: this.data.page + 1 });
      this.loadList();
    }
  },

  async onPullDownRefresh() {
    await this.loadFirst();
    wx.stopPullDownRefresh();
  },

  goDetail(e) {
    wx.navigateTo({ url: `/packageScene/product-detail/index?id=${e.detail.id}` });
  },

  goHome() {
    wx.switchTab({ url: '/pages/index/index' });
  }
});
