// 搜索页：款号/品类/关键词 + 本地搜索历史
const productSrv = require('../../services/product.js');

const HISTORY_KEY = 'dk_search_history';

Page({
  data: {
    keyword: '',
    history: [],
    result: [],
    searched: false,
    loading: false,
    approved: false
  },

  onLoad() {
    this.setData({
      history: wx.getStorageSync(HISTORY_KEY) || [],
      approved: getApp().isApproved()
    });
    this._skipNextShowRefresh = true;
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
      if (this.data.searched && this.data.keyword) await this.doSearch(this.data.keyword);
    } catch (err) {
      console.error('搜索页刷新审核状态失败：', err);
    }
  },

  onInput(e) {
    this.setData({ keyword: e.detail.value });
  },

  async doSearch(kw) {
    const keyword = (kw || this.data.keyword || '').trim();
    if (!keyword) {
      wx.showToast({ title: '请输入关键词', icon: 'none' });
      return;
    }
    this.setData({ keyword, loading: true, searched: true });
    // 写历史（去重，最多 10 条）
    let history = [keyword, ...this.data.history.filter((x) => x !== keyword)].slice(0, 10);
    wx.setStorageSync(HISTORY_KEY, history);
    this.setData({ history });

    try {
      const res = await productSrv.getProductList({ keyword, page: 1, size: 50 });
      this.setData({ result: res.list || [], approved: !!res.approved, loading: false });
    } catch (err) {
      console.error('搜索失败：', err);
      this.setData({ loading: false });
      wx.showToast({ title: '搜索失败', icon: 'none' });
    }
  },

  tapHistory(e) {
    this.doSearch(e.currentTarget.dataset.kw);
  },

  clearHistory() {
    wx.removeStorageSync(HISTORY_KEY);
    this.setData({ history: [] });
  },

  goDetail(e) {
    wx.navigateTo({ url: `/packageScene/product-detail/index?id=${e.detail.id}` });
  }
});
