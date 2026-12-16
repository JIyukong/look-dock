// 分类页：品牌分段 × 品类宫格
const { BRANDS, CATEGORIES } = require('../../config/env.js');

Page({
  data: {
    brands: [{ code: 'all', name: '全部' }, ...BRANDS],
    activeBrand: 'all',
    categories: CATEGORIES
  },

  switchBrand(e) {
    this.setData({ activeBrand: e.currentTarget.dataset.code });
  },

  // 点击品类 → 商品列表（带品牌、品类参数）
  goList(e) {
    const category = e.currentTarget.dataset.code;
    const brand = this.data.activeBrand === 'all' ? '' : this.data.activeBrand;
    wx.navigateTo({
      url: `/packageScene/product-list/index?brand=${brand}&category=${encodeURIComponent(category)}`
    });
  },

  // 查看某品牌全部款
  goBrandAll() {
    const brand = this.data.activeBrand === 'all' ? '' : this.data.activeBrand;
    wx.navigateTo({ url: `/packageScene/product-list/index?brand=${brand}` });
  }
});
