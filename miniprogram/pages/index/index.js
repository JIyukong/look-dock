// 首页：双品牌切换 + 四大场景 + 7/15/30 日真实热销名次
const productSrv = require('../../services/product.js');
const { SCENE, SCENE_META } = require('../../utils/constants.js');
const { BRANDS } = require('../../config/env.js');

Page({
  data: {
    brands: [{ code: 'all', name: '全部' }, ...BRANDS],
    activeBrand: 'all',
    periods: [
      { key: 'd7', name: '近7天' },
      { key: 'd15', name: '近15天' },
      { key: 'd30', name: '近30天' }
    ],
    activePeriod: 'd7',
    scenes: [
      { key: SCENE.NEW, ...SCENE_META[SCENE.NEW], icon: '新' },
      { key: SCENE.HOT, ...SCENE_META[SCENE.HOT], icon: '榜' },
      { key: SCENE.STOCK, ...SCENE_META[SCENE.STOCK], icon: '存' },
      { key: SCENE.REORDER, ...SCENE_META[SCENE.REORDER], icon: '翻' }
    ],
    hotList: [],
    approved: false,
    loading: true
  },

  onShow() {
    this.initCustomer();
    this.loadHot();
  },

  async initCustomer() {
    try {
      const info = await getApp().refreshCustomer();
      this.setData({ approved: info && info.status === 'approved' });
    } catch (err) {
      console.error('客户态获取失败：', err);
    }
  },

  async loadHot() {
    this.setData({ loading: true });
    try {
      const res = await productSrv.getSceneList({
        scene: SCENE.HOT,
        period: this.data.activePeriod,
        brand: this.data.activeBrand === 'all' ? '' : this.data.activeBrand,
        page: 1,
        size: 4
      });
      this.setData({
        hotList: res.list || [],
        approved: !!res.approved,
        loading: false
      });
    } catch (err) {
      console.error('热销榜加载失败：', err);
      this.setData({ loading: false });
    }
  },

  switchBrand(e) {
    const code = e.currentTarget.dataset.code;
    if (code === this.data.activeBrand) return;
    this.setData({ activeBrand: code }, () => this.loadHot());
  },

  switchPeriod(e) {
    const period = e.currentTarget.dataset.period;
    if (!period || period === this.data.activePeriod) return;
    this.setData({ activePeriod: period }, () => this.loadHot());
  },

  goScene(e) {
    const scene = e.currentTarget.dataset.scene;
    const brand = this.data.activeBrand === 'all' ? '' : this.data.activeBrand;
    wx.navigateTo({
      url: `/packageScene/scene-list/index?scene=${scene}&brand=${brand}&period=${this.data.activePeriod}`
    });
  },

  goSearch() {
    wx.navigateTo({ url: '/packageScene/search/index' });
  },

  goDetail(e) {
    wx.navigateTo({ url: `/packageScene/product-detail/index?id=${e.detail.id}` });
  },

  onShareAppMessage() {
    return {
      title: 'welover / apecta 店主看款，新品热销实时掌握',
      path: '/pages/index/index'
    };
  },
  onShareTimeline() {
    return { title: '店主看款，新品热销实时掌握' };
  }
});
