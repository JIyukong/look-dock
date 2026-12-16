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
    this._skipNextShowRefresh = true;
    this.loadDetail();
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
      // 审核降级时立即移除旧商品视图，防止已下发的价格/库存继续停留在页面。
      if (!approved) this.setData({ product: null, approved: false, priceText: '', stockText: '' });
      await this.loadDetail();
    } catch (err) {
      console.error('详情页刷新审核状态失败：', err);
    }
  },

  async loadDetail() {
    try {
      const product = await productSrv.getProductDetail(this.data.id);
      const approved = !!product.viewerApproved;
      // 预售或已确认待入库时，零库存只表示现货为 0；不虚构到货日期。
      const noStock = product.stockLevel
        ? product.stockLevel === 'empty'
        : Math.max(0, Number(product.stock) || 0) <= 0;
      const hasIncoming = approved && Number(product.incoming) > 0;
      const isSoldOut = product.status === PRODUCT_STATUS.SOLD_OUT
        || (product.status !== PRODUCT_STATUS.PRESALE && noStock && !hasIncoming);
      const priceText = approved && product.priceFen > 0 ? fenToYuan(product.priceFen) : '';
      const levelText = { enough: '库存充足', tight: '库存紧张', empty: '暂时缺货' };
      let stockText;
      if (approved && noStock && product.incoming > 0) {
        stockText = `现货 0 件；待入库 ${product.incoming} 件，可先报意向，到货时间咨询销售`;
      } else if (isSoldOut) {
        stockText = '暂时缺货，可联系销售确认到货';
      } else if (product.status === PRODUCT_STATUS.PRESALE && noStock) {
        stockText = approved ? '预售排期中，可先报意向；预计出货时间咨询销售' : '预售 / 排期中，出货信息审核后可见';
      } else if (approved) {
        stockText = `可售库存 ${product.stock} 件`;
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
    if (!this.data.approved) {
      wx.showModal({
        title: '审核后可加意向单',
        content: '提交手机号申请并通过审核后，即可选款生成报货清单转发销售。',
        confirmText: '去申请',
        success: (r) => {
          if (r.confirm) wx.navigateTo({ url: '/packageUser/register/index' });
        }
      });
      return;
    }
    if (this.data.isSoldOut) {
      wx.showToast({ title: '暂时缺货，可联系销售确认到货', icon: 'none' });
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
      wx.showToast({ title: err.message || '加入失败', icon: 'none' });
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
