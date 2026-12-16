// utils/constants.js —— 全局业务常量

// 四大场景
const SCENE = {
  NEW: 'new',        // 新款速递（按上新日期）
  HOT: 'hot',        // 爆款榜（按销量/热度）
  STOCK: 'stock',    // 库存捡漏（剩余库存驱动）
  REORDER: 'reorder' // 翻单预告（现货/预售+出货日）
};

const SCENE_META = {
  new: { title: '新款速递', desc: '按上新日期，每周新款第一时间看', tag: 'NEW' },
  hot: { title: '热销榜', desc: '只看真实名次，不公开销量件数', tag: 'HOT' },
  stock: { title: '现货库存', desc: '按可售库存排序，补货捡漏', tag: '库存' },
  reorder: { title: '到货 / 翻单', desc: '预售或有待入库的款式', tag: '翻单' }
};

// 客户审核状态
const CUSTOMER_STATUS = {
  PENDING: 'pending',   // 待审核
  APPROVED: 'approved', // 已通过（可见价格/真实库存）
  REJECTED: 'rejected', // 已拒绝
  BANNED: 'banned'      // 已封禁
};

// 商品售卖状态
const PRODUCT_STATUS = {
  ON_SALE: 'on_sale',   // 现货
  PRESALE: 'presale',   // 预售/翻单
  SOLD_OUT: 'sold_out'  // 售罄
};

// 未审核客户看到的库存三档
const STOCK_LEVEL = {
  ENOUGH: { level: 'enough', text: '库存充足' },
  TIGHT: { level: 'tight', text: '库存紧张' },
  EMPTY: { level: 'empty', text: '已售罄' }
};

// 分页默认
const PAGE_SIZE = 10;

module.exports = {
  SCENE,
  SCENE_META,
  CUSTOMER_STATUS,
  PRODUCT_STATUS,
  STOCK_LEVEL,
  PAGE_SIZE
};
