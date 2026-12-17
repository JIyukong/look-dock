// 意向单：仅保存商品快照、规格和数量；不锁库存、不产生交易、不保存价格。
const { randomBytes } = require('crypto');
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const { withFreshImageUrls } = require('./product-view.js');

const COL = 'wish_list';
const PRODUCTS = 'products';
const CUSTOMERS = 'customers';

async function getDoc(openid) {
  const res = await db.collection(COL).where({ openid }).limit(1).get();
  return res.data[0] || null;
}

async function getCustomer(openid) {
  const res = await db.collection(CUSTOMERS).where({ openid }).limit(1).get();
  return res.data[0] || null;
}

async function isApproved(openid) {
  const customer = await getCustomer(openid);
  return !!customer && customer.status === 'approved';
}

function maskPhone(phone) {
  const value = String(phone || '');
  return value.length === 11 ? `${value.slice(0, 3)}****${value.slice(-4)}` : '';
}

// 只比较清单业务内容，避免每次进入页面都轮换 shareId、使已发出的卡片失效。
function shareSignature(items) {
  return JSON.stringify((items || []).map((item) => ({
    wishId: item.wishId || '',
    productId: item.productId || '',
    sku: item.sku || '',
    name: item.name || '',
    // cover 可能是临时签名 URL，不参与业务内容比较；数据库应持久化 cloud:// fileID。
    brand: item.brand || '',
    color: item.color || '',
    size: item.size || '',
    qty: Number(item.qty) || 0,
    minOrder: Number(item.minOrder) || 1,
    addedAt: item.addedAt || 0
  })));
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { code: 4011, message: '缺少微信登录上下文，请在小程序端调用' };

  // 销售打开分享卡片时读取指定快照；shareId 随机且不可枚举，不返回完整手机号。
  if (event.action === 'getShared') {
    const shareId = String(event.shareId || '');
    if (!/^[a-f0-9]{24}$/.test(shareId)) return { code: 4001, message: '分享清单不存在或已失效' };
    const res = await db.collection(COL).where({ shareId }).limit(1).get();
    const shared = res.data[0];
    if (!shared || !Array.isArray(shared.sharedItems) || !shared.sharedItems.length) {
      return { code: 4040, message: '分享清单不存在、已更新或已清空' };
    }
    const items = shared.sharedItems;
    await withFreshImageUrls(cloud, items, false);
    return { code: 0, data: { list: items, phoneMasked: shared.sharePhoneMasked || '' } };
  }

  const doc = await getDoc(OPENID);

  if (event.action === 'list') {
    const items = (doc && doc.items) || [];
    await withFreshImageUrls(cloud, items, false);
    return { code: 0, data: items };
  }

  if (event.action === 'add') {
    if (!(await isApproved(OPENID))) return { code: 4031, message: '审核通过后才能生成报货清单' };
    const input = event.item || {};
    const productId = String(input.productId || '');
    if (!productId) return { code: 4001, message: '缺少商品信息' };

    const productRes = await db.collection(PRODUCTS).doc(productId).get().catch(() => null);
    const product = productRes && productRes.data;
    if (!product || product.visible === false) return { code: 4040, message: '款式不存在或已下架' };
    const stock = Math.max(0, Number(product.stock) || 0);
    const incoming = Math.max(0, Number(product.incoming) || 0);
    const allowsBackorder = product.status === 'presale' || incoming > 0;
    if (product.status === 'sold_out' || (stock <= 0 && !allowsBackorder)) {
      return { code: 4090, message: '该款暂时缺货且暂无待入库记录，可联系销售确认到货' };
    }

    const color = String(input.color || '');
    const size = String(input.size || '');
    const colors = Array.isArray(product.colors) ? product.colors : [];
    const sizes = Array.isArray(product.sizes) ? product.sizes : [];
    if (!colors.includes(color) || !sizes.includes(size)) return { code: 4001, message: '请选择有效的颜色和尺码' };

    const minOrder = Math.max(1, Number(product.minOrder) || 1);
    const qty = Math.floor(Number(input.qty));
    if (!Number.isFinite(qty) || qty < minOrder || qty > 999) {
      return { code: 4001, message: `数量需为 ${minOrder}-999 件的整数` };
    }

    const wishId = `${product._id}_${color}_${size}`;
    const snapshot = {
      wishId,
      productId: product._id,
      sku: product.sku,
      name: product.name,
      cover: product.cover || (product.images && product.images[0]) || '',
      brand: product.brand,
      color,
      size,
      qty,
      minOrder,
      addedAt: Date.now()
    };
    const items = [snapshot, ...((doc && doc.items) || []).filter((item) => item.wishId !== wishId)];

    if (doc) {
      await db.collection(COL).doc(doc._id).update({ data: { items, updatedAt: db.serverDate() } });
    } else {
      await db.collection(COL).add({
        data: { openid: OPENID, items, createdAt: db.serverDate(), updatedAt: db.serverDate() }
      });
    }
    await withFreshImageUrls(cloud, items, false);
    return { code: 0, data: items };
  }

  if (event.action === 'createShare') {
    const items = (doc && doc.items) || [];
    if (!doc || !items.length) return { code: 4001, message: '清单为空，暂不能分享' };
    const customer = await getCustomer(OPENID);
    const sharePhoneMasked = maskPhone(customer && customer.phone);
    const canReuse = /^[a-f0-9]{24}$/.test(String(doc.shareId || ''))
      && Array.isArray(doc.sharedItems)
      && doc.sharedItems.length
      && shareSignature(doc.sharedItems) === shareSignature(items);

    if (canReuse) {
      return {
        code: 0,
        data: { shareId: doc.shareId, phoneMasked: doc.sharePhoneMasked || sharePhoneMasked }
      };
    }

    const shareId = randomBytes(12).toString('hex');
    await db.collection(COL).doc(doc._id).update({
      data: {
        shareId,
        sharedItems: items,
        sharePhoneMasked,
        sharedAt: db.serverDate(),
        updatedAt: db.serverDate()
      }
    });
    return { code: 0, data: { shareId, phoneMasked: sharePhoneMasked } };
  }

  if (event.action === 'remove') {
    const items = ((doc && doc.items) || []).filter((item) => item.wishId !== event.wishId);
    if (doc) await db.collection(COL).doc(doc._id).update({ data: { items, updatedAt: db.serverDate() } });
    await withFreshImageUrls(cloud, items, false);
    return { code: 0, data: items };
  }

  if (event.action === 'clear') {
    if (doc) {
      await db.collection(COL).doc(doc._id).update({
        data: { items: [], shareId: '', sharedItems: [], sharePhoneMasked: '', updatedAt: db.serverDate() }
      });
    }
    return { code: 0, data: [] };
  }

  return { code: 4004, message: `未知 action: ${event.action}` };
};
