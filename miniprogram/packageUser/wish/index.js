// 意向单：汇总报货清单，复制或分享只读快照给销售；不锁库存、不产生交易。
const wishSrv = require('../../services/wish.js');

Page({
  data: {
    list: [],
    phoneMasked: '',
    shareText: '',
    shareId: '',
    readOnly: false
  },

  onLoad(options) {
    const shareId = String((options && options.shareId) || '');
    if (shareId) this.setData({ shareId, readOnly: true });
  },

  onShow() {
    if (this.data.readOnly) this.loadShared();
    else this.load();
  },

  async load() {
    const list = await wishSrv.list().catch(() => []);
    const customer = await getApp().refreshCustomer().catch(() => getApp().globalData.customerInfo || {});
    const phoneMasked = (customer && customer.phoneMasked) || '';
    const shareText = wishSrv.buildShareText(list, phoneMasked);
    this.setData({ list: list || [], phoneMasked, shareText });
    if (list && list.length) this.prepareShare();
  },

  async loadShared() {
    try {
      const result = await wishSrv.getShared(this.data.shareId);
      const list = (result && result.list) || [];
      const phoneMasked = (result && result.phoneMasked) || '';
      this.setData({
        list,
        phoneMasked,
        shareText: wishSrv.buildShareText(list, phoneMasked)
      });
    } catch (err) {
      wx.showModal({
        title: '清单无法打开',
        content: err.message || '分享可能已更新或清空，请让店主重新分享',
        showCancel: false,
        success: () => wx.switchTab({ url: '/pages/index/index' })
      });
    }
  },

  async prepareShare() {
    if (this.data.readOnly || !this.data.list.length) return;
    try {
      const share = await wishSrv.createShare();
      this.setData({ shareId: share.shareId || '' });
    } catch (err) {
      console.error('创建清单分享快照失败：', err);
      this.setData({ shareId: '' });
    }
  },

  async onRemove(e) {
    if (this.data.readOnly) return;
    const wishId = e.currentTarget.dataset.id;
    const list = await wishSrv.removeItem(wishId).catch(() => this.data.list);
    const shareText = wishSrv.buildShareText(list, this.data.phoneMasked);
    this.setData({ list, shareText, shareId: '' });
    if (list.length) this.prepareShare();
  },

  onClear() {
    if (this.data.readOnly || !this.data.list.length) return;
    wx.showModal({
      title: '清空意向单',
      content: '确定清空全部报货款吗？',
      success: async (r) => {
        if (r.confirm) {
          await wishSrv.clear();
          this.setData({ list: [], shareText: '', shareId: '' });
        }
      }
    });
  },

  onCopy() {
    if (!this.data.shareText) return;
    // 首次调用时由微信展示官方隐私授权弹窗；未同意或复制失败时可改用微信转发。
    wx.setClipboardData({
      data: this.data.shareText,
      success: () => wx.showToast({ title: '清单已复制，发给销售吧', icon: 'none' }),
      fail: () => wx.showToast({ title: '复制未完成，可改用转发清单', icon: 'none' })
    });
  },

  goHome() {
    wx.switchTab({ url: '/pages/index/index' });
  },

  onShareAppMessage() {
    if (this.data.shareId) {
      return {
        title: `报货清单（${this.data.list.length} 款）请销售确认`,
        path: `/packageUser/wish/index?shareId=${this.data.shareId}`
      };
    }
    return {
      title: 'welover / apecta 店主看款，新品热销真实名次',
      path: '/pages/index/index'
    };
  }
});
