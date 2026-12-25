import unittest
from datetime import datetime
from erp.verified import CN, GOODS, ORDERS, INVENTORY, SourceError, completion, crosscheck


class Verified(unittest.TestCase):
    now=datetime(2026,12,24,6,tzinfo=CN)
    start='ERP每日数据同步开始: 数据集=inventory,goods,sales, 销售范围=2026-11-24至2026-12-23'
    finish='ERP每日数据同步全部成功'
    events=[start,'inventory写入ODS完成: 200行','goods写入ODS完成: 80行','sales写入ODS完成: 300行',finish]

    def check(self,events):
        return completion([f'2026-12-24 05:00:{n:02d} [INFO] [main.log:run_daily_sync:51] '+e
                           for n,e in enumerate(events)],self.now)

    def test_require_last_complete_current_rolling_batch(self):
        e=self.events
        self.assertEqual(self.check(e)[2],dict(inventory=200,goods=80,sales=300))
        for bad in [[],e[:-1],e[:2]+e[3:],e+[self.start],e+[self.start,'ERP每日数据同步失败:'],
                    e[:2]+e[1:],e[:1]+e,[self.start.replace('12-23','12-22')]+e[1:]]:
            with self.assertRaises(SourceError):
                self.check(bad)

    def test_sales_grouping_does_not_mask_owed_or_wrong_day(self):
        sale=dict(款号='001',日期='2026-12-23',门店='A',类型='销售',数量=3,发=2,欠=1)
        combined=dict(sale,数量=6,发=4,欠=2)
        crosscheck(ORDERS,[sale,sale],[combined],set(),1)
        for bad in [dict(combined,发=5,欠=1),dict(combined,日期='2026-12-22'),dict(combined,门店='B')]:
            with self.assertRaises(SourceError):
                crosscheck(ORDERS,[sale,sale],[bad],set(),1)

    def test_product_must_appear_in_fresh_export(self):
        p=dict(款号='001',品牌='WELOVER',批发价=80,库存=6)
        crosscheck(GOODS,[p],[p,dict(p,款号='old')],{'001'},1)
        with self.assertRaises(SourceError):
            crosscheck(GOODS,[dict(p,款号='1')],[p],{'001'},1)
        with self.assertRaises(SourceError):
            crosscheck(GOODS,[p],[dict(p,批发价=81)],{'001'},1)

    def test_inventory_same_row_count_different_reservations(self):
        row=dict(仓库='A',款号='001',品牌='A',颜色='白',尺码='M',库存=4,待发货=2,待入库=0,可用库存数=2)
        crosscheck(INVENTORY,[row],[row],set(),1)
        for bad in [[],[row,row],[dict(row,待发货=3,可用库存数=1)]]:
            with self.assertRaises(SourceError):
                crosscheck(INVENTORY,[row],bad,set(),1)
