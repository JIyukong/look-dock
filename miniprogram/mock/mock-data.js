// 仅在云环境 ID 缺失时使用的只读兜底资料；不含价格、真实库存件数或销量件数。
// 正常开发与线上均走云函数，图片由云函数换取临时访问地址。
const MOCK_PRODUCTS = [
  {
    _id: '162K197054',
    sku: '162K197054',
    name: '微喇牛仔裤',
    brand: 'welover',
    category: '牛仔裤',
    categoryName: '牛仔裤',
    cover: '',
    images: [],
    status: 'on_sale',
    stockLevel: 'tight',
    launchDate: '2026-04-09',
    colors: ['牛仔蓝'],
    sizes: ['S', 'M', 'L'],
    minOrder: 1,
    material: '',
    sellingPoint: '',
    afterSales: '质量问题包换；非质量问题请在拿货前与销售确认。',
    ranks: { d7: 108, d15: 164, d30: 212 },
    rankWindowEnd: '2026-12-15',
    viewerApproved: false
  },
  {
    _id: '164S198170',
    sku: '164S198170',
    name: '复古费尔岛提花羊毛上衣',
    brand: 'welover',
    category: '毛衣/针织',
    categoryName: '毛衣/针织',
    cover: '',
    images: [],
    status: 'on_sale',
    stockLevel: 'empty',
    launchDate: '2025-10-23',
    colors: ['藏青', '茶咖'],
    sizes: ['均码'],
    minOrder: 1,
    material: '',
    sellingPoint: '',
    afterSales: '质量问题包换；非质量问题请在拿货前与销售确认。',
    ranks: { d7: 52, d15: 58, d30: 71 },
    rankWindowEnd: '2026-12-15',
    viewerApproved: false
  }
];

const MOCK_CUSTOMER = {
  _id: 'mock_customer',
  status: 'pending',
  phoneMasked: '',
  phoneVerified: false,
  avatarUrl: ''
};

module.exports = {
  MOCK_PRODUCTS,
  MOCK_CUSTOMER
};
