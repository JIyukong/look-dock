from datetime import datetime
from collections import Counter
from unittest import TestCase,main
from erp.bridge import products,aggregate,snapshot,CN,check_period

at=datetime(2026,12,21,9,0,tzinfo=CN)
catalog,_=products([{'款号':'25195','品牌':'WELOVER','批发价':'128.00'}])
mapping={'brand':'WELOVER','products':[{'sku':'25195','priceFen':12800,'variants':[
    {'color':'米灰','size':'M','id':'V1'},{'color':'米灰','size':'S','id':'V2'}]}]}
line={'当前日期':'2026-12-21','仓库':'一仓','款号':'25195','颜色':'米灰','尺码':'M','可用库存数':2,
      '品牌':'WELOVER','库存':8,'待发货':6,'在途数':20,'待入库':0}

class Bridge(TestCase):
    def test_shipment(self):
        sale={'款号':'25195','日期':'2026-12-21','类型':'销售','数量':10,'发':8,'欠':2,'门店':'APECTA'}
        sent,returned,metrics=aggregate(catalog,[sale,dict(sale,日期='2026-12-20'),
            dict(sale,类型='退货',数量=-1,发=0,欠=0,门店='WELOVER')],at.date())
        self.assertEqual((sent['25195'],returned['25195'],metrics['周内跨门店款数']),(8,1,1))
        with self.assertRaises(ValueError):
            aggregate(catalog,[dict(sale,发=12)],at.date())

    def test_period(self):
        week=[{'日期':'2026-12-'+str(n)} for n in [21,22,23]]
        thursday=at.date().replace(day=24)
        check_period(week,thursday)
        with self.assertRaises(ValueError):
            check_period(week[::2],thursday)
        with self.assertRaises(ValueError):
            check_period(week,at.date())

    def test_available(self):
        data=snapshot(catalog,Counter(),[line],mapping,at,{'一仓'})
        self.assertEqual(data['snapshot']['stock'],[{'id':'V1','sku':'25195','available':2}])
        self.assertEqual(data['review']['unknownVariants'],1)
        self.assertEqual(data['snapshot']['unknown'],['V2'])
        self.assertNotIn('在途',str(data))

    def test_bad_import(self):
        for rows in [[line,line],[dict(line,品牌='APECTA')],[dict(line,可用库存数=None)],
                     [dict(line,当前日期='2026-12-20')],[]]:
            with self.assertRaises(ValueError):
                snapshot(catalog,Counter(),rows,mapping,at,{'一仓'})

    def test_multiwarehouse(self):
        second=dict(line,仓库='二仓',可用库存数=3,库存=9)
        data=snapshot(catalog,Counter(),[line,second],mapping,at,{'一仓','二仓'})
        self.assertEqual(data['snapshot']['stock'][0]['available'],5)
        with self.assertRaises(ValueError):
            snapshot(catalog,Counter(),[line],mapping,at,{'一仓','二仓'})

    def test_incoming_not_on_hand(self):
        incoming=dict(line,待入库=20,库存=6,可用库存数=20)
        del incoming['当前日期']
        deficit=dict(line,尺码='S',库存=5,可用库存数=-1)
        data=snapshot(catalog,Counter(),[incoming,deficit],mapping,at,{'一仓'})
        self.assertEqual(data['snapshot']['stock'],[{'id':'V1','sku':'25195','available':0}])
        self.assertEqual(data['review']['negativeVariants'],1)
        with self.assertRaises(ValueError):
            snapshot(catalog,Counter(),[dict(incoming,可用库存数=99)],mapping,at,{'一仓'})

if __name__=='__main__':main()
