// ============================================================
// 环境配置（已由 CloudBase MCP 自动回填，环境：jingxin-1 / 个人版 / ap-shanghai）
// ============================================================

// 云开发环境 ID（云开发控制台 → 设置 → 环境 ID）
const ENV_ID = 'jingxin-1-d6g7y0fil6624f129';

// 云环境是否已配置（未配置时本地预览会走 mock，不会白屏报错）
const isCloudReady = ENV_ID && ENV_ID !== 'YOUR_ENV_ID';

// 双品牌常量
const BRANDS = [
  { code: 'welover', name: 'welover', desc: '极简通勤 · 宽松剪裁' },
  { code: 'apecta', name: 'apecta', desc: '韩系冷感 · 极简剪裁' }
];

// 首期只放已导入真实商品的品类；后续按款号明细的“类别”原值扩充。
const CATEGORIES = [
  { code: '牛仔裤', name: '牛仔裤', mark: '牛' },
  { code: '毛衣/针织', name: '毛衣/针织', mark: '针' }
];

module.exports = {
  ENV_ID,
  isCloudReady,
  BRANDS,
  CATEGORIES
};
