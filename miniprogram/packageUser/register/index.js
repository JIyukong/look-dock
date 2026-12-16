// 店主注册：提交门店信息，进入审核（审核制准入）
const customerSrv = require('../../services/customer.js');

Page({
  data: {
    form: {
      shopName: '',
      contactName: '',
      remark: ''
    },
    agreed: false,
    submitting: false
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`form.${field}`]: e.detail.value });
  },

  toggleAgree() {
    this.setData({ agreed: !this.data.agreed });
  },

  // 打开隐私保护指引（需在小程序后台配置后生效）
  openPrivacy() {
    // open-type="openPrivacyContract" 在 WXML 上直接处理，这里保留兜底
  },

  validate() {
    const { shopName, contactName } = this.data.form;
    if (!shopName.trim()) return '请填写门店名称';
    if (!contactName.trim()) return '请填写联系人';
    if (!this.data.agreed) return '请先阅读并同意隐私保护指引';
    return '';
  },

  async onSubmit() {
    const err = this.validate();
    if (err) {
      wx.showToast({ title: err, icon: 'none' });
      return;
    }
    this.setData({ submitting: true });
    try {
      await customerSrv.register(this.data.form);
      await getApp().refreshCustomer();
      wx.redirectTo({ url: '/packageUser/pending/index' });
    } catch (e) {
      console.error('注册提交失败：', e);
      wx.showToast({ title: '提交失败，请稍后再试', icon: 'none' });
    } finally {
      this.setData({ submitting: false });
    }
  }
});
