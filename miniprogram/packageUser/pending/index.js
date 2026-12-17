// 审核等待页：可手动刷新审核状态；手机号仅展示脱敏结果。
const { CUSTOMER_STATUS } = require('../../utils/constants.js');

const VIEW_COPY = {
  pending: {
    title: '资料审核中',
    desc: '申请由档口人工核对，通过后即可查看批发价与真实库存；请稍后刷新本页。'
  },
  approved: {
    title: '审核已通过',
    desc: '现在可以查看批发价、真实可售库存和到货信息。'
  },
  rejected: {
    title: '审核未通过',
    desc: '可核对手机号后重新提交，或直接联系销售处理。'
  },
  banned: {
    title: '账号已停用',
    desc: '如需恢复看价权限，请联系销售处理。'
  },
  none: {
    title: '尚未提交申请',
    desc: '提交手机号并通过档口审核后，即可查看批发价与真实库存。'
  }
};

Page({
  data: {
    status: 'pending',
    phoneMasked: '',
    statusTitle: VIEW_COPY.pending.title,
    statusDesc: VIEW_COPY.pending.desc
  },

  onShow() {
    this.syncStatus();
  },

  renderStatus(info) {
    const status = info ? info.status : 'none';
    const copy = VIEW_COPY[status] || VIEW_COPY.none;
    this.setData({
      status,
      phoneMasked: (info && info.phoneMasked) || '',
      statusTitle: copy.title,
      statusDesc: copy.desc
    });
  },

  async syncStatus() {
    try {
      const info = await getApp().refreshCustomer();
      this.renderStatus(info);
    } catch (err) {
      console.error('审核状态读取失败：', err);
      this.renderStatus(getApp().globalData.customerInfo);
    }
  },

  async onRefresh() {
    wx.showLoading({ title: '刷新中', mask: true });
    try {
      const info = await getApp().refreshCustomer();
      wx.hideLoading();
      this.renderStatus(info);
      if (!info) {
        wx.showToast({ title: '暂无提交记录', icon: 'none' });
        return;
      }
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
          content: '可核对手机号后重新提交，或联系销售处理',
          confirmText: '重新提交',
          success: (res) => {
            if (res.confirm) this.onReapply();
          }
        });
      } else if (info.status === CUSTOMER_STATUS.PENDING) {
        wx.showToast({ title: '仍在审核中', icon: 'none' });
      }
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: '刷新失败，请稍后重试', icon: 'none' });
    }
  },

  onReapply() {
    wx.redirectTo({ url: '/packageUser/register/index' });
  },

  goHome() {
    wx.switchTab({ url: '/pages/index/index' });
  }
});
