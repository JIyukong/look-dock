// 商品视图模型：显式白名单输出，避免成本、供应商、销量件数等内部字段误下发。
const RANK_PERIODS = [
  { key: 'd7', days: 7 },
  { key: 'd15', days: 15 },
  { key: 'd30', days: 30 }
];

const PUBLIC_FIELDS = [
  '_id', 'sku', 'name', 'brand', 'category', 'categoryName', 'year', 'season',
  'cover', 'images', 'status', 'launchDate', 'colors', 'sizes', 'minOrder',
  'material', 'sellingPoint', 'afterSales', 'ranks', 'rankWindowEnd',
  'createdAt', 'updatedAt'
];

function startOfTodayInChina() {
  const now = new Date(Date.now() + 8 * 60 * 60 * 1000);
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function parseDateOnly(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return null;
  const [year, month, day] = String(value).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function daysBetween(dateText, today) {
  const date = parseDateOnly(dateText);
  if (!date) return null;
  return Math.floor((today.getTime() - date.getTime()) / 86400000);
}

function newState(launchDate, today = startOfTodayInChina()) {
  const ageDays = daysBetween(launchDate, today);
  if (ageDays === null || ageDays > 14) {
    return { newTag: 'over15', newTagShort: '', newTagText: '上架超过15天' };
  }
  if (ageDays < 0) return { newTag: 'upcoming', newTagShort: '', newTagText: '待上架' };
  if (ageDays <= 2) return { newTag: 'new3', newTagShort: '3天新', newTagText: '最近3天上新' };
  if (ageDays <= 6) return { newTag: 'new7', newTagShort: '7天新', newTagText: '最近7天上新' };
  return { newTag: 'new15', newTagShort: '15天新', newTagText: '最近15天上新' };
}

function toStockLevel(stock) {
  const n = Math.max(0, Number(stock) || 0);
  if (n <= 0) return 'empty';
  if (n <= 20) return 'tight';
  return 'enough';
}

function decorate(product, approved, period) {
  if (!product) return null;
  const out = {};
  PUBLIC_FIELDS.forEach((field) => {
    if (product[field] !== undefined) out[field] = product[field];
  });

  const stock = Math.max(0, Number(product.stock) || 0);
  out.stockLevel = toStockLevel(stock);
  if (approved) {
    out.priceFen = Number(product.priceFen) || 0;
    out.stock = stock;
    out.incoming = Math.max(0, Number(product.incoming) || 0);
    if (product.eta) out.eta = product.eta;
  }

  Object.assign(out, newState(product.launchDate));
  out.rankList = RANK_PERIODS.map(({ key, days }) => {
    const rank = Number(product.ranks && product.ranks[key]);
    if (!Number.isInteger(rank) || rank <= 0) return null;
    return {
      period: key,
      days,
      rank,
      text: `近${days}日热销第${rank}名`,
      short: `${days}日 #${rank}`
    };
  }).filter(Boolean);

  if (period) {
    const matched = out.rankList.find((item) => item.period === period);
    out.hotRank = matched ? matched.rank : 0;
    out.hotRankText = matched ? matched.text : '';
    out.hotRankShort = matched ? matched.short : '';
  }

  out.viewerApproved = !!approved;
  if (!out.cover && out.images && out.images[0]) out.cover = out.images[0];
  return out;
}

async function withFreshImageUrls(cloud, products, includeAllImages = false) {
  const fileIDs = [];
  products.forEach((product) => {
    const paths = includeAllImages ? (product.images || []) : [product.cover];
    paths.forEach((value) => {
      if (typeof value === 'string' && value.startsWith('cloud://') && !fileIDs.includes(value)) {
        fileIDs.push(value);
      }
    });
  });
  if (!fileIDs.length) return products;

  const urlMap = {};
  for (let i = 0; i < fileIDs.length; i += 50) {
    const batch = fileIDs.slice(i, i + 50);
    try {
      const result = await cloud.getTempFileURL({ fileList: batch });
      (result.fileList || []).forEach((item) => {
        if (item.status === 0 && item.tempFileURL) urlMap[item.fileID] = item.tempFileURL;
      });
    } catch (error) {
      console.error('getTempFileURL failed', error);
    }
  }

  products.forEach((product) => {
    if (urlMap[product.cover]) product.cover = urlMap[product.cover];
    if (Array.isArray(product.images)) {
      product.images = product.images.map((image) => urlMap[image] || image);
    }
  });
  return products;
}

module.exports = {
  RANK_PERIODS,
  startOfTodayInChina,
  newState,
  toStockLevel,
  decorate,
  withFreshImageUrls
};
