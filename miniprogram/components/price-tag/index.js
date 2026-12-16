// 价格/库存权限展示组件：未审核只看三档库存、看不到价格
const { fenToYuan, stockToLevel } = require('../../utils/util.js');
const { PRODUCT_STATUS } = require('../../utils/constants.js');

// 云端未审核只下发 stockLevel 枚举，这里映射为中文
const LEVEL_TEXT = { enough: '库存充足', tight: '库存紧张', empty: '已售罄' };

Component({
  properties: {
    product: { type: Object, value: {} },
    approved: { type: Boolean, value: false }
  },
  data: {
    priceText: '',
    stockText: '',
    isSoldOut: false,
    locked: true
  },
  observers: {
    'product, approved'(product, approved) {
      if (!product) return;
      // 售罄优先看状态；云端未审核已删除真实 stock，改用 stockLevel 判断
      const isSoldOut = product.status === PRODUCT_STATUS.SOLD_OUT
        || (approved ? Number(product.stock) <= 0 : product.stockLevel === 'empty');
      const priceText = approved ? `¥${fenToYuan(product.priceFen)}` : '审核后可见';
      let stockText;
      if (isSoldOut) {
        stockText = '已售罄';
      } else if (approved) {
        stockText = `库存 ${product.stock} 件`;
      } else if (product.stockLevel) {
        // 云端裁剪后的三档
        stockText = LEVEL_TEXT[product.stockLevel] || '库存充足';
      } else {
        // 本地 mock 兜底：由真实件数转三档
        stockText = stockToLevel(product.stock).text;
      }
      this.setData({ priceText, stockText, isSoldOut, locked: !approved });
    }
  }
});
