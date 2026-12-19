'use strict';

const { badRequest } = require('./errors');

const PRODUCT_STATUSES = ['on_sale', 'presale', 'sold_out'];
const CUSTOMER_STATUSES = ['pending', 'approved', 'rejected', 'banned'];
const FOLLOWUP_STATUSES = ['to_contact', 'contacted', 'confirmed', 'offline_closed', 'closed'];

function pageOptions(event) {
  const page = Math.max(1, Math.floor(Number(event.page) || 1));
  const pageSize = Math.min(50, Math.max(1, Math.floor(Number(event.pageSize) || 20)));
  return { page, pageSize, skip: (page - 1) * pageSize };
}

function text(value, maxLength) {
  return String(value === undefined || value === null ? '' : value).trim().slice(0, maxLength);
}

function optionalText(value, maxLength, fieldName) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw badRequest(`${fieldName}格式不正确`);
  return text(value, maxLength);
}

function integer(value, fieldName, min, max) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw badRequest(`${fieldName}需为 ${min}-${max} 之间的整数`);
  }
  return number;
}

function expectedVersion(value) {
  if (value === undefined || value === null || value === '') return 1;
  return integer(value, '数据版本', 1, 100000000);
}

function booleanValue(value, fieldName) {
  if (typeof value !== 'boolean') throw badRequest(`${fieldName}格式不正确`);
  return value;
}

function dateOnly(value, fieldName) {
  const valueText = text(value, 10);
  if (!valueText) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valueText)) throw badRequest(`${fieldName}需为 YYYY-MM-DD`);
  const [year, month, day] = valueText.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) {
    throw badRequest(`${fieldName}不是有效日期`);
  }
  return valueText;
}

function stringList(value, fieldName, maxItems, maxItemLength = 80) {
  if (!Array.isArray(value) || value.length > maxItems) {
    throw badRequest(`${fieldName}最多 ${maxItems} 项`);
  }
  return value.map((item) => {
    if (typeof item !== 'string') throw badRequest(`${fieldName}格式不正确`);
    const normalized = item.trim();
    if (normalized.length > maxItemLength) {
      throw badRequest(`${fieldName}单项不能超过 ${maxItemLength} 个字符`);
    }
    return normalized;
  }).filter(Boolean);
}

function cloudFileId(value, fieldName) {
  if (typeof value !== 'string') throw badRequest(`${fieldName}格式不正确`);
  const fileID = value.trim();
  if (!fileID) return '';
  if (!fileID.startsWith('cloud://')) throw badRequest(`${fieldName}必须使用云存储 fileID`);
  if (fileID.length > 500) throw badRequest(`${fieldName}不能超过 500 个字符`);
  return fileID;
}

function imageList(value) {
  if (!Array.isArray(value) || value.length > 9) {
    throw badRequest('商品图片最多 9 项');
  }
  return value.map((fileID) => cloudFileId(fileID, '商品图片')).filter(Boolean);
}

function normalizeProductInput(input, creating) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw badRequest('商品内容不合法');
  const out = {};

  if (input.sku !== undefined || creating) {
    const sku = text(input.sku, 40).toUpperCase();
    if (!/^[A-Z0-9_-]{4,40}$/.test(sku)) throw badRequest('款号需为 4-40 位字母、数字、下划线或短横线');
    out.sku = sku;
  }
  if (input.name !== undefined || creating) {
    const name = text(input.name, 80);
    if (!name) throw badRequest('请填写商品名称');
    out.name = name;
  }
  if (input.brand !== undefined || creating) {
    const brand = text(input.brand, 20);
    if (!['welover', 'apecta'].includes(brand)) throw badRequest('品牌只能是 welover 或 apecta');
    out.brand = brand;
  }
  if (input.category !== undefined || creating) {
    const category = text(input.category, 30);
    if (!category) throw badRequest('请填写品类');
    out.category = category;
    out.categoryName = input.categoryName === undefined ? category : text(input.categoryName, 30) || category;
  }

  const textFields = [
    ['categoryName', 30, '品类名称'],
    ['season', 20, '季节'],
    ['material', 200, '面料'],
    ['sellingPoint', 1000, '卖点'],
    ['afterSales', 1000, '售后文案'],
    ['eta', 10, '预计出货日期']
  ];
  textFields.forEach(([field, length, label]) => {
    const value = optionalText(input[field], length, label);
    if (value !== undefined) out[field] = field === 'eta' ? dateOnly(value, label) : value;
  });

  if (input.year !== undefined) {
    out.year = input.year === '' || input.year === null ? null : integer(input.year, '年份', 2000, 2100);
  }
  if (input.priceFen !== undefined) out.priceFen = integer(input.priceFen, '批发价（分）', 0, 1000000000);
  if (input.minOrder !== undefined) out.minOrder = integer(input.minOrder, '起批量', 1, 999);
  if (input.stock !== undefined) out.stock = integer(input.stock, '可售库存', -999999, 9999999);
  if (input.incoming !== undefined) out.incoming = integer(input.incoming, '待入库', 0, 9999999);
  if (input.status !== undefined) {
    if (!PRODUCT_STATUSES.includes(input.status)) throw badRequest('商品销售状态不合法');
    out.status = input.status;
  }
  if (input.visible !== undefined) out.visible = booleanValue(input.visible, '可见性');
  if (input.launchDate !== undefined) out.launchDate = dateOnly(input.launchDate, '上架日期');
  if (input.colors !== undefined) out.colors = stringList(input.colors, '颜色', 30);
  if (input.sizes !== undefined) out.sizes = stringList(input.sizes, '尺码', 30);
  if (input.images !== undefined) out.images = imageList(input.images);
  if (input.cover !== undefined) out.cover = cloudFileId(input.cover, '商品封面');

  if (creating) {
    if (!out.launchDate) out.launchDate = '';
    if (!out.status) out.status = 'on_sale';
    if (out.visible === undefined) out.visible = true;
    if (out.priceFen === undefined) out.priceFen = 0;
    if (out.minOrder === undefined) out.minOrder = 1;
    if (out.stock === undefined) out.stock = 0;
    if (out.incoming === undefined) out.incoming = 0;
    if (!out.colors) out.colors = [];
    if (!out.sizes) out.sizes = [];
    if (!out.images) out.images = [];
    if (!out.cover) out.cover = out.images[0] || '';
  }
  return out;
}

function normalizeReviewAction(action, targetStatus) {
  if (!['approve', 'reject', 'ban', 'restore'].includes(action)) throw badRequest('审核动作不合法');
  if (action === 'restore') {
    const status = targetStatus || 'approved';
    if (!['approved', 'rejected'].includes(status)) throw badRequest('恢复状态不合法');
    return status;
  }
  return { approve: 'approved', reject: 'rejected', ban: 'banned' }[action];
}

function normalizeFollowupInput(input) {
  const out = {};
  if (input.status !== undefined) {
    if (!FOLLOWUP_STATUSES.includes(input.status)) throw badRequest('跟进状态不合法');
    out.status = input.status;
  }
  if (input.nextFollowUpAt !== undefined) {
    if (input.nextFollowUpAt === null || input.nextFollowUpAt === '') {
      out.nextFollowUpAt = null;
    } else {
      const time = new Date(input.nextFollowUpAt);
      if (Number.isNaN(time.getTime())) throw badRequest('下次跟进时间不合法');
      out.nextFollowUpAt = time;
    }
  }
  if (!Object.keys(out).length) throw badRequest('没有需要更新的跟进内容');
  return out;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = {
  CUSTOMER_STATUSES,
  PRODUCT_STATUSES,
  FOLLOWUP_STATUSES,
  pageOptions,
  text,
  integer,
  expectedVersion,
  booleanValue,
  dateOnly,
  normalizeProductInput,
  normalizeReviewAction,
  normalizeFollowupInput,
  escapeRegExp
};
