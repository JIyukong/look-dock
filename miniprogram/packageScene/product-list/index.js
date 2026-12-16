// 商品列表：按品牌/品类/关键词
const productSrv = require('../../services/product.js');
const { PAGE_SIZE } = require('../../utils/constants.js');

Page({
  data: {
    brand: '',
    category: '',
    keyword: '',
    list: [],
    page: 1,
    size: PAGE_SIZE,
    hasMore: true,
    loading: false,
    approved: false
  },

  onLoad(options) {
    this.setData({
      brand: options.brand || '',
      category: options.category || '',
      keyword: options.keyword ? decodeURIComponent(options.keyword) : '',
      approved: getApp().isApproved()
    });
    if (this.data.keyword) {
      wx.setNavigationBarTitle({ title: `搜索：${this.data.keyword}` });
    }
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
      // 降级时先隐藏价格，再重新拉取白名单视图，避免旧数据继续留在页面上。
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
      const res = await productSrv.getProductList({
        brand: this.data.brand,
        category: this.data.category,
        keyword: this.data.keyword,
        page: this.data.page,
        size: this.data.size
      });
      const merged = this.data.page === 1 ? res.list : this.data.list.concat(res.list || []);
      this.setData({ list: merged, hasMore: res.hasMore, approved: !!res.approved, loading: false });
    } catch (err) {
      console.error('商品列表加载失败：', err);
      this.setData({ loading: false });
      wx.showToast({ title: '加载失败', icon: 'none' });
    }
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
