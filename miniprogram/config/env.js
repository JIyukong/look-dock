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

// 品类（可按实际台账扩充，建议与数据库 category 字段对齐）
const CATEGORIES = [
  { code: 'knit', name: '毛衫针织' },
  { code: 'down', name: '羽绒棉服' },
  { code: 'pants', name: '休闲裤' },
  { code: 'jeans', name: '牛仔裤' }
];

module.exports = {
  ENV_ID,
  isCloudReady,
  BRANDS,
  CATEGORIES
};
