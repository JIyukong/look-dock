// 价格/库存权限展示组件：未审核只看三档库存、看不到价格
const { fenToYuan, stockToLevel } = require('../../utils/util.js');
const { PRODUCT_STATUS } = require('../../utils/constants.js');

// 云端未审核只下发 stockLevel 枚举，这里映射为中文
const LEVEL_TEXT = { enough: '库存充足', tight: '库存紧张', empty: '暂时缺货' };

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
      // 预售或已确认有待入库时，零库存只代表现货为 0，不等于彻底售罄。
      const noStock = product.stockLevel
        ? product.stockLevel === 'empty'
        : Math.max(0, Number(product.stock) || 0) <= 0;
      const hasIncoming = approved && Number(product.incoming) > 0;
      const isSoldOut = product.status === PRODUCT_STATUS.SOLD_OUT
        || (product.status !== PRODUCT_STATUS.PRESALE && noStock && !hasIncoming);
      const priceText = approved
        ? (product.priceFen > 0 ? `¥${fenToYuan(product.priceFen)}` : '价格待同步')
        : '审核后可见';
      let stockText;
      if (approved && noStock && Number(product.incoming) > 0) {
        stockText = `现货 0 件；待入库 ${product.incoming} 件`;
      } else if (isSoldOut) {
        stockText = '暂时缺货，可咨询到货';
      } else if (product.status === PRODUCT_STATUS.PRESALE && noStock) {
        stockText = approved ? '预售排期中，可先报意向' : '预售 / 排期中';
      } else if (approved) {
        stockText = `可售 ${product.stock} 件`;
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
