// 申请看价：微信手机号验证（或人工复核）+ 选填头像；不收集地址、门店名和昵称。
const customerSrv = require('../../services/customer.js');
const { isCloudReady } = require('../../config/env.js');

Page({
  data: {
    avatarTempPath: '',
    phone: '',
    manualMode: false,
    submitting: false
  },

  onChooseAvatar(e) {
    const avatarUrl = e.detail.avatarUrl;
    if (avatarUrl) this.setData({ avatarTempPath: avatarUrl });
  },

  onPhoneInput(e) {
    this.setData({ phone: e.detail.value });
  },

  toggleManualMode() {
    this.setData({ manualMode: !this.data.manualMode });
  },

  async uploadAvatar() {
    if (!this.data.avatarTempPath) return '';
    if (!isCloudReady) return '';
    const matched = String(this.data.avatarTempPath).match(/\.(png|jpe?g|webp)(?:\?|$)/i);
    const extension = matched ? matched[1].toLowerCase().replace('jpeg', 'jpg') : 'jpg';
    const random = Math.random().toString(36).slice(2, 10);
    const cloudPath = `avatars/${Date.now()}-${random}.${extension}`;
    const result = await wx.cloud.uploadFile({
      cloudPath,
      filePath: this.data.avatarTempPath
    });
    return result.fileID;
  },

  async submitRegistration(payload) {
    if (this.data.submitting) return;
    this.setData({ submitting: true });
    wx.showLoading({ title: '提交中', mask: true });
    try {
      const avatarFileID = await this.uploadAvatar();
      const record = await customerSrv.register({
        ...payload,
        avatarFileID,
        privacyAgreed: true
      });
      await getApp().refreshCustomer();
      wx.hideLoading();
      if (record && record.status === 'approved') {
        wx.showToast({ title: '审核已通过', icon: 'success' });
        setTimeout(() => wx.switchTab({ url: '/pages/index/index' }), 500);
      } else {
        wx.redirectTo({ url: '/packageUser/pending/index' });
      }
    } catch (err) {
      wx.hideLoading();
      console.error('注册提交失败：', err);
      wx.showModal({
        title: '暂时无法提交',
        content: err.message || '请稍后重试，或直接联系销售开通',
        showCancel: false
      });
    } finally {
      this.setData({ submitting: false });
    }
  },

  onGetPhoneNumber(e) {
    if (e.detail.code) {
      this.submitRegistration({ phoneCode: e.detail.code });
      return;
    }
    if (e.detail.errno === 1400001) {
      wx.showModal({
        title: '微信验证次数不足',
        content: '可改用手动填写手机号，由销售人工核对。',
        confirmText: '手动填写',
        success: (res) => {
          if (res.confirm) this.setData({ manualMode: true });
        }
      });
      return;
    }
    this.setData({ manualMode: true });
    wx.showToast({ title: '可手动填写手机号', icon: 'none' });
  },

  onManualSubmit() {
    const phone = this.data.phone.trim();
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      wx.showToast({ title: '请填写正确的手机号', icon: 'none' });
      return;
    }
    const submit = () => this.submitRegistration({ phone });
    if (wx.requirePrivacyAuthorize) {
      wx.requirePrivacyAuthorize({
        success: submit,
        fail: () => wx.showToast({ title: '需同意隐私指引后提交', icon: 'none' })
      });
    } else {
      submit();
    }
  }
});
