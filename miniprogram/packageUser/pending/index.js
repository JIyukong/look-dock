// 审核等待页：可手动刷新审核状态
const { CUSTOMER_STATUS } = require('../../utils/constants.js');

Page({
  data: {
    status: 'pending',
    shopName: ''
  },

  onShow() {
    this.syncStatus();
  },

  async syncStatus() {
    const info = getApp().globalData.customerInfo;
    if (info) {
      this.setData({ status: info.status, shopName: info.shopName || '' });
    }
  },

  async onRefresh() {
    wx.showLoading({ title: '刷新中' });
    try {
      const info = await getApp().refreshCustomer();
      wx.hideLoading();
      if (!info) {
        wx.showToast({ title: '暂无提交记录', icon: 'none' });
        return;
      }
      this.setData({ status: info.status, shopName: info.shopName || '' });
      if (info.status === CUSTOMER_STATUS.APPROVED) {
        wx.showModal({
          title: '审核已通过',
          content: '现在可以查看批发价与真实库存了',
          showCancel: false,
          success: () => wx.switchTab({ url: '/pages/index/index' })
        });
      } else if (info.status === CUSTOMER_STATUS.REJECTED) {
        wx.showModal({
          title: '审核未通过',
          content: '请补充或更正门店信息后重新提交',
          confirmText: '重新提交',
          success: (r) => {
            if (r.confirm) wx.redirectTo({ url: '/packageUser/register/index' });
          }
        });
      } else {
        wx.showToast({ title: '仍在审核中', icon: 'none' });
      }
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: '刷新失败', icon: 'none' });
    }
  },

  goHome() {
    wx.switchTab({ url: '/pages/index/index' });
  }
});
