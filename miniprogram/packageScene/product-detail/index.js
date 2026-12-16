// 商品详情：图集/权限价格库存/规格/收藏/加意向单/分享
const productSrv = require('../../services/product.js');
const favoriteSrv = require('../../services/favorite.js');
const wishSrv = require('../../services/wish.js');
const { fenToYuan, stockToLevel } = require('../../utils/util.js');
const { PRODUCT_STATUS, CUSTOMER_STATUS } = require('../../utils/constants.js');

Page({
  data: {
    id: '',
    product: null,
    approved: false,
    favored: false,
    priceText: '',
    stockText: '',
    isSoldOut: false,
    // 意向单弹层
    showPicker: false,
    colorIndex: 0,
    sizeIndex: 0,
    qty: 1
  },

  onLoad(options) {
    this.setData({ id: options.id || '' });
    this.loadDetail();
  },

  async loadDetail() {
    try {
      const product = await productSrv.getProductDetail(this.data.id);
      const app = getApp();
      const approved = app.isApproved();
      // 售罄优先看状态；云端未审核已删真实 stock，改用 stockLevel
      const isSoldOut = product.status === PRODUCT_STATUS.SOLD_OUT
        || (approved ? Number(product.stock) <= 0 : product.stockLevel === 'empty');
      const priceText = approved ? fenToYuan(product.priceFen) : '';
      const levelText = { enough: '库存充足', tight: '库存紧张', empty: '已售罄' };
      let stockText;
      if (isSoldOut) {
        stockText = '已售罄';
      } else if (approved) {
        stockText = `剩余库存 ${product.stock} 件`;
      } else if (product.stockLevel) {
        stockText = levelText[product.stockLevel] || '库存充足';
      } else {
        stockText = stockToLevel(product.stock).text; // 本地 mock 兜底
      }
      const favored = await favoriteSrv.has(product._id).catch(() => false);
      this.setData({
        product,
        approved,
        favored,
        priceText,
        stockText,
        isSoldOut,
        qty: product.minOrder || 1
      });
    } catch (err) {
      console.error('详情加载失败：', err);
      wx.showToast({ title: '加载失败', icon: 'none' });
    }
  },

  previewImage(e) {
    const current = e.currentTarget.dataset.url;
    wx.previewImage({ current, urls: this.data.product.images });
  },

  async onToggleFav() {
    if (!this.data.product) return;
    try {
      const res = await favoriteSrv.toggle(this.data.product._id);
      this.setData({ favored: res.favored });
      wx.showToast({ title: res.favored ? '已收藏' : '已取消', icon: 'none' });
    } catch (err) {
      wx.showToast({ title: '操作失败', icon: 'none' });
    }
  },

  // 点击加意向单：未审核先引导认证
  onOpenPicker() {
    if (this.data.isSoldOut) {
      wx.showToast({ title: '该款已售罄', icon: 'none' });
      return;
    }
    if (!this.data.approved) {
      wx.showModal({
        title: '认证后可加意向单',
        content: '完成门店信息提交并通过审核后，即可选款生成报货清单转发销售。',
        confirmText: '去认证',
        success: (r) => {
          if (r.confirm) wx.navigateTo({ url: '/packageUser/register/index' });
        }
      });
      return;
    }
    this.setData({ showPicker: true });
  },

  closePicker() {
    this.setData({ showPicker: false });
  },
  pickColor(e) {
    this.setData({ colorIndex: Number(e.currentTarget.dataset.index) });
  },
  pickSize(e) {
    this.setData({ sizeIndex: Number(e.currentTarget.dataset.index) });
  },
  changeQty(e) {
    const step = Number(e.currentTarget.dataset.step);
    const min = this.data.product.minOrder || 1;
    let qty = this.data.qty + step;
    if (qty < min) qty = min;
    this.setData({ qty });
  },

  async confirmWish() {
    const { product, colorIndex, sizeIndex, qty } = this.data;
    try {
      await wishSrv.addItem(product, {
        color: product.colors[colorIndex],
        size: product.sizes[sizeIndex],
        qty
      });
      this.setData({ showPicker: false });
      wx.showModal({
        title: '已加入意向单',
        content: '可在「我的-意向单」生成报货清单转发销售。',
        confirmText: '查看意向单',
        success: (r) => {
          if (r.confirm) wx.navigateTo({ url: '/packageUser/wish/index' });
        }
      });
    } catch (err) {
      wx.showToast({ title: '加入失败', icon: 'none' });
    }
  },

  onShareAppMessage() {
    const p = this.data.product;
    return {
      title: p ? `${p.name}｜款号 ${p.sku}` : '档口新款',
      path: `/packageScene/product-detail/index?id=${this.data.id}`
    };
  },
  onShareTimeline() {
    return { query: `id=${this.data.id}` };
  }
});
