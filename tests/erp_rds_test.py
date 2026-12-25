import unittest
from datetime import datetime, timedelta
from erp.rds import GOODS, INVENTORY, ORDERS, preview, validate, CN, SourceError


class Warehouse(unittest.TestCase):
    def test_same_day_import_deadline(self):
        start=self.now.replace(hour=5,minute=4,second=17)
        self.info[INVENTORY]['stamp']=start.replace(tzinfo=None)
        self.assertEqual(validate(self.info,start+timedelta(hours=12)),start)
        with self.assertRaisesRegex(SourceError,'库存更新时间'):
            validate(self.info,start+timedelta(hours=12,seconds=1))

    def test_material_options(self):
        from erp.materials import consistent_options
        rows=[dict(颜色='黑',尺码='M'),dict(颜色='白',尺码='S')]
        self.assertTrue(consistent_options(dict(颜色='白, 黑',尺码='S,M'),rows))
        for colors,sizes in [('黑','M,S'),('黑,白','S,M,L'),(None,'S,M')]:
            self.assertFalse(consistent_options(dict(颜色=colors,尺码=sizes),rows))

    def test_display_sizes(self):
        from erp.materials import size_order
        self.assertEqual(sorted(['L','XL','S','XS','M'],key=size_order),['XS','S','M','L','XL'])
        self.assertEqual(sorted(['110','90','100'],key=size_order),['90','100','110'])

    def setUp(self):
        self.now=datetime(2026,12,22,9,tzinfo=CN)
        today=self.now.date()
        self.info={GOODS:dict(n=2),ORDERS:dict(n=2,latest=today),
                   INVENTORY:dict(n=2,dated=2,earliest=today,latest=today,stamp=self.now.replace(tzinfo=None))}
        self.data={t:[] for t in self.info}
        self.mappings=[]
        for brand,sku in [('WELOVER','00123'),('APECTA','A01')]:
            self.data[GOODS].append(dict(款号=sku,品牌=brand,批发价=128,库存=5))
            self.data[INVENTORY].append(dict(仓库=brand,款号=sku,品牌=brand,颜色='白',尺码='M',库存=5,
                待发货=3,待入库=20,可用库存数=22,当前日期=today))
            self.data[ORDERS].append(dict(款号=sku,门店=brand,日期=today-timedelta(days=1),
                                          类型='销售',发=6,数量=8,欠=2))
            self.mappings.append(dict(brand=brand,products=[dict(sku=sku,priceFen=12800,
                variants=[dict(id=sku+'M',color='白',size='M')])]))

    def execute(self,sql,args=None):
        self.assertTrue(sql.startswith('SELECT '))
        for field in ['*','订单号','客户','采购价','店员','备注']:
            self.assertNotIn(field,sql)
        self.result=self.data[next(t for t in self.data if t in sql)]

    def fetchall(self):
        return self.result

    def test_launch_review_keeps_returns_and_shortages_separate(self):
        from erp.launch_review import reconcile
        for p in self.data[GOODS]:
            p['名称']='测试'
        inv=self.data[INVENTORY]
        inv[0].update(待发货=5,可用库存数=20)
        inv.append(dict(inv[0],尺码='L',库存=0,待发货=2,可用库存数=18))
        self.mappings[0]['products'][0]['variants'].append(dict(id='L',color='白',size='L'))
        sales=self.data[ORDERS]
        sales.extend([dict(sales[0],类型='退货',数量=-1,发=0,欠=0),dict(sales[0],款号='OTHER')])
        result=preview(self,self.info,self.mappings,self.now)
        def check():
            return reconcile(self.mappings,result,inv,self.data[GOODS],sales,self.now.date())
        rows,details,outside=check()
        self.assertEqual(rows[0][3:10],[6,1,2,0,1,1,2])
        self.assertEqual(details[0][-1],'待发超过账面')
        self.assertEqual(outside,{'缺少商品档案':1})
        result['outputs'][0]['snapshot']['stock'][0]['available']=99
        with self.assertRaisesRegex(ValueError,'可用量'):
            check()

    def test_both_brands(self):
        output=preview(self,self.info,self.mappings,self.now)['outputs']
        self.assertEqual(len(output),2)
        for row in output:
            self.assertEqual(row['snapshot']['stock'][0]['available'],2)
            self.assertEqual(row['snapshot']['shipments'][0]['count'],6)
        self.mappings[0]['products'][0]['variants'].append(dict(id='missing',color='白',size='L'))
        with self.assertRaisesRegex(SourceError,'规格缺行'):
            preview(self,self.info,self.mappings,self.now)

    def test_empty_stale_mixed(self):
        for table in self.info:
            with self.assertRaises(SourceError):
                preview(None,{**self.info,table:dict(n=0)},[],self.now)
        for table,field,value in [(INVENTORY,'dated',1),(INVENTORY,'earliest',self.now.date()-timedelta(days=1)),
                                   (ORDERS,'latest',self.now.date()-timedelta(days=2)),
                                   (INVENTORY,'stamp',self.now-timedelta(hours=13))]:
            with self.assertRaises(SourceError):
                validate({**self.info,table:{**self.info[table],field:value}},self.now)

    def test_old_styles_do_not_block_current_styles(self):
        self.data[GOODS].extend([dict(款号='OLD',品牌='WELOVER',批发价=None,库存=90),
                                 dict(款号='OLD2',品牌='APECTA',批发价=0,库存=42)])
        result=preview(self,self.info,self.mappings,self.now)
        self.assertEqual(result['outputs'][0]['snapshot']['stock'][0]['sku'],'00123')
        for price in [None,0,-1]:
            self.data[GOODS][0]['批发价']=price
            with self.assertRaisesRegex(SourceError,'批发价'):
                preview(self,self.info,self.mappings,self.now)

    def test_no_guessing_skus_or_brands(self):
        for field,value in [('款号','123'),('品牌','APECTA')]:
            with self.subTest(field=field):
                row=self.data[GOODS][0]
                old=row[field]
                row[field]=value
                with self.assertRaisesRegex(SourceError,'款号'):
                    preview(self,self.info,self.mappings,self.now)
                row[field]=old
        self.data[GOODS].append(self.data[GOODS][1].copy())
        with self.assertRaisesRegex(SourceError,'重复'):
            preview(self,self.info,self.mappings,self.now)
