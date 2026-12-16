// 客户申请：手机号（微信验证或人工复核）+ 选填头像；审核状态仅由后台修改。
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const CUSTOMERS = 'customers';
const ALLOW_MANUAL_PHONE = true;

async function getCurrentCustomer(openid) {
  const res = await db.collection(CUSTOMERS).where({ openid }).limit(1).get();
  return res.data[0] || null;
}

function normalizePhone(value) {
  let phone = String(value || '').replace(/[\s-()]/g, '');
  phone = phone.replace(/^(?:\+86|0086|86)/, '');
  return /^1[3-9]\d{9}$/.test(phone) ? phone : '';
}

function maskPhone(phone) {
  const value = String(phone || '');
  return value.length === 11 ? `${value.slice(0, 3)}****${value.slice(-4)}` : '';
}

async function toPublicRecord(record) {
  if (!record) return null;
  let avatarUrl = '';
  if (record.avatarFileID) {
    try {
      const result = await cloud.getTempFileURL({ fileList: [record.avatarFileID] });
      const item = result.fileList && result.fileList[0];
      if (item && item.status === 0) avatarUrl = item.tempFileURL;
    } catch (error) {
      console.error('avatar temp url failed', error);
    }
  }
  return {
    _id: record._id,
    status: record.status,
    phoneMasked: maskPhone(record.phone),
    phoneVerified: !!record.phoneVerified,
    avatarUrl,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt
  };
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { code: 4011, message: '缺少微信登录上下文，请在小程序端调用' };
  const action = event.action;

  if (action === 'getCurrent') {
    return { code: 0, data: await toPublicRecord(await getCurrentCustomer(OPENID)) };
  }

  if (action === 'register') {
    const form = event.form || {};
    if (form.privacyAgreed !== true) {
      return { code: 4001, message: '请先阅读并同意隐私保护指引' };
    }

    let phone = '';
    let phoneVerified = false;

    if (form.phoneCode) {
      try {
        const result = await cloud.openapi.phonenumber.getPhoneNumber({ code: String(form.phoneCode) });
        const info = result.phoneInfo || result.phone_info || {};
        phone = normalizePhone(info.purePhoneNumber || info.phoneNumber);
        phoneVerified = true;
      } catch (error) {
        console.error('getPhoneNumber failed', error.errCode || error.code, error.errMsg || error.message);
        return { code: 4002, message: '微信手机号验证失败，请重新获取或使用手动填写' };
      }
      if (!phone) return { code: 4002, message: '未取得有效手机号，请重试' };
    } else if (ALLOW_MANUAL_PHONE) {
      phone = normalizePhone(form.phone);
      if (!phone) return { code: 4001, message: '请填写正确的 11 位手机号' };
    } else {
      return { code: 4001, message: '请先验证手机号' };
    }

    const avatarFileID = typeof form.avatarFileID === 'string' ? form.avatarFileID.trim().slice(0, 500) : '';
    if (avatarFileID && (!avatarFileID.startsWith('cloud://') || !avatarFileID.includes('/avatars/'))) {
      return { code: 4001, message: '头像文件不合法' };
    }

    const existing = await getCurrentCustomer(OPENID);
    if (existing && existing.status === 'banned') {
      return { code: 4031, message: '账号已停用，请联系销售处理' };
    }

    const now = db.serverDate();
    const payload = {
      phone,
      phoneVerified,
      phoneUpdatedAt: now,
      avatarFileID: avatarFileID || (existing && existing.avatarFileID) || '',
      updatedAt: now
    };

    if (!existing) {
      await db.collection(CUSTOMERS).add({
        data: {
          openid: OPENID,
          ...payload,
          status: 'pending',
          approvalType: 'manual',
          createdAt: now
        }
      });
    } else {
      const nextStatus = existing.status === 'approved' ? 'approved' : 'pending';
      await db.collection(CUSTOMERS).doc(existing._id).update({
        data: {
          ...payload,
          status: nextStatus,
          // 仅更新老档案时清理废弃字段；新增文档不能使用 remove 指令。
          shopName: _.remove(),
          contactName: _.remove(),
          remark: _.remove(),
          address: _.remove(),
          unionid: _.remove(),
          lastLoginAt: _.remove()
        }
      });
    }

    return { code: 0, data: await toPublicRecord(await getCurrentCustomer(OPENID)) };
  }

  return { code: 4004, message: `未知 action: ${action}` };
};
