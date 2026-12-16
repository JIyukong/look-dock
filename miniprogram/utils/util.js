// utils/util.js —— 通用工具函数
const { STOCK_LEVEL } = require('./constants.js');

// 时间戳/日期字符串格式化：YYYY-MM-DD
function formatDate(input) {
  if (!input) return '';
  const d = input instanceof Date ? input : new Date(input);
  if (isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// 真实库存数 → 未审核客户可见的三档（服务端也会做同样裁剪，这里仅兜底展示）
function stockToLevel(qty) {
  const n = Number(qty) || 0;
  if (n <= 0) return STOCK_LEVEL.EMPTY;
  if (n <= 20) return STOCK_LEVEL.TIGHT;
  return STOCK_LEVEL.ENOUGH;
}

// 金额（分）→ 元字符串。云数据库建议金额存分，避免浮点误差
function fenToYuan(fen) {
  if (fen === null || fen === undefined || fen === '') return '';
  return (Number(fen) / 100).toFixed(2);
}

// 简单防抖
function debounce(fn, wait = 300) {
  let timer = null;
  return function (...args) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), wait);
  };
}

module.exports = {
  formatDate,
  stockToLevel,
  fenToYuan,
  debounce
};
