// 我的：客户审核状态 + 收藏/意向单/订阅/联系销售
const wishSrv = require('../../services/wish.js');
const { CUSTOMER_STATUS } = require('../../utils/constants.js');

// TODO(下午): 在小程序后台「订阅消息」申请模板后，替换为真实模板 ID
const SUBSCRIBE_TMPL_IDS = ['YOUR_TEMPLATE_ID'];

const STATUS_TEXT = {
  pending: '审核中',
  approved: '已认证店主',
  rejected: '未通过审核',
  banned: '账号已停用'
};

Page({
  data: {
    customer: null,
    statusText: '未注册',
    approved: false,
    wishCount: 0
  },

  onShow() {
    this.loadAll();
  },

  async loadAll() {
    try {
      const customer = await getApp().refreshCustomer();
      const wishList = await wishSrv.list();
      this.setData({
        customer,
        statusText: customer ? STATUS_TEXT[customer.status] || '未注册' : '未注册',
        approved: customer && customer.status === CUSTOMER_STATUS.APPROVED,
        wishCount: (wishList || []).length
      });
    } catch (err) {
      console.error('我的页数据加载失败：', err);
    }
  },

  // 状态卡点击：按状态分流
  onStatusTap() {
    const { customer } = this.data;
    if (!customer || customer.status === CUSTOMER_STATUS.REJECTED) {
      wx.navigateTo({ url: '/packageUser/register/index' });
    } else if (customer.status === CUSTOMER_STATUS.PENDING) {
      wx.navigateTo({ url: '/packageUser/pending/index' });
    }
  },

  goRegister() {
    wx.navigateTo({ url: '/packageUser/register/index' });
  },
  goPending() {
    wx.navigateTo({ url: '/packageUser/pending/index' });
  },
  goFavorite() {
    wx.navigateTo({ url: '/packageUser/favorite/index' });
  },
  goWish() {
    wx.navigateTo({ url: '/packageUser/wish/index' });
  },

  // 订阅上新/翻单通知（用户主动点击触发，符合订阅消息合规要求）
  onSubscribe() {
    if (SUBSCRIBE_TMPL_IDS[0] === 'YOUR_TEMPLATE_ID') {
      wx.showModal({
        title: '订阅模板待配置',
        content: '下午在小程序后台申请订阅消息模板后，把模板 ID 填入本页 SUBSCRIBE_TMPL_IDS 即可生效。',
        showCancel: false
      });
      return;
    }
    wx.requestSubscribeMessage({
      tmplIds: SUBSCRIBE_TMPL_IDS,
      success: (res) => {
        const accepted = SUBSCRIBE_TMPL_IDS.some((id) => res[id] === 'accept');
        wx.showToast({ title: accepted ? '订阅成功' : '未授权订阅', icon: 'none' });
      },
      fail: () => wx.showToast({ title: '订阅失败，请稍后再试', icon: 'none' })
    });
  },

  onShareAppMessage() {
    return { title: '档口看款小程序，店主拿货更高效', path: '/pages/index/index' };
  }
});
