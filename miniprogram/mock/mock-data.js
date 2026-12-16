// mock/mock-data.js —— 云环境未配置时的本地预览数据（字段与云数据库集合保持一致）
const { PRODUCT_STATUS } = require('../utils/constants.js');

// 占位封面（纯色块，避免无图裂图；正式环境替换为云存储 fileID/CDN 地址）
const cover = (text) =>
  `https://placehold.co/600x800/f2f2f2/969799?text=${encodeURIComponent(text)}`;

function buildMockProducts() {
  const brands = ['welover', 'apecta'];
  const categories = [
    { code: 'knit', name: '毛衫针织' },
    { code: 'down', name: '羽绒棉服' },
    { code: 'pants', name: '休闲裤' },
    { code: 'jeans', name: '牛仔裤' }
  ];
  const list = [];
  for (let i = 1; i <= 12; i++) {
    const brand = brands[i % 2];
    const cat = categories[i % 4];
    const status =
      i % 7 === 0 ? PRODUCT_STATUS.SOLD_OUT : i % 4 === 0 ? PRODUCT_STATUS.PRESALE : PRODUCT_STATUS.ON_SALE;
    list.push({
      _id: `mock_${String(i).padStart(3, '0')}`,
      sku: `${brand === 'welover' ? 'W' : 'A'}${2026}${String(1000 + i)}`,
      name: `${brand === 'welover' ? '极简通勤' : '韩系冷感'}${cat.name}款 ${i}`,
      brand,
      category: cat.code,
      categoryName: cat.name,
      cover: cover(`${brand} ${i}`),
      images: [cover(`款${i}-1`), cover(`款${i}-2`), cover(`款${i}-3`)],
      priceFen: 8900 + i * 500,          // 批发价（分），未审核不下发
      marketFen: 15900 + i * 500,
      status,
      stock: status === PRODUCT_STATUS.SOLD_OUT ? 0 : (i * 13) % 60,
      salesCount: (200 - i * 11 + 50) % 200,
      launchDate: `2026-12-${String(((i % 14) + 1)).padStart(2, '0')}`,
      eta: status === PRODUCT_STATUS.PRESALE ? '2026-12-22' : '', // 预售预计出货日
      minOrder: 5,                        // 起批量（件）
      material: cat.code === 'knit' ? '高质羊毛纱线' : cat.code === 'down' ? '90 白鸭绒' : '高密棉混纺',
      sellingPoint: '版型宽松不挑人，面料耐穿，主打三年实穿',
      colors: ['米白', '炭灰', '咖色'],
      sizes: ['S', 'M', 'L', 'XL'],
      afterSales: '质量问题包换，非质量问题不退不换',
      updatedAt: Date.now()
    });
  }
  return list;
}

const MOCK_PRODUCTS = buildMockProducts();

// 本地预览默认客户态：pending 可直接看到"隐藏价格"效果；想预览 approved，把 status 改成 approved
const MOCK_CUSTOMER = {
  _id: 'mock_customer_1',
  openid: 'mock_openid',
  shopName: '示例社区女装店',
  contactName: '张店主',
  status: 'pending',
  createdAt: '2026-12-15'
};

module.exports = {
  MOCK_PRODUCTS,
  MOCK_CUSTOMER
};
