"""Local-only review of the proposed assortment against one read-only ERP snapshot."""
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from pathlib import Path
import json
import sys

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter

from .bridge import aggregate, quantity, text
from .rds import BRANDS, CN, GOODS, INVENTORY, ORDERS, ROOT, inspect, preview, reader


def reconcile(mappings, result, inventory, products, sales, today):
    selected={p['sku']:m['brand'] for m in mappings for p in m['products']}
    current={p['sku']:p for m in mappings for p in m['products']}
    archive={text(r['款号']):r for r in products}
    shipped,returned,metrics=aggregate(selected,sales,today)
    rows,other={},Counter()
    for r in inventory:
        sku=text(r['款号'])
        if sku not in selected:
            continue
        if text(r['仓库'])!=selected[sku]:
            other[sku]+=quantity(r['库存'])
            continue
        key=(sku,text(r['颜色']),text(r['尺码']))
        if key in rows:
            raise ValueError('同仓色码重复')
        rows[key]=r
    details,styles=[],[]
    for output in result['outputs']:
        s=output['snapshot']
        brand=s['brand']
        known={v['id']:v['available'] for v in s['stock']}
        unknown=set(s['unknown'])
        if {r['sku']:r['count'] for r in s['shipments']}!={k:v for k,v in shipped.items() if v and selected[k]==brand}:
            raise ValueError('实发数与展厅快照不一致')
        for sku in sorted((k for k in selected if selected[k]==brand),key=lambda k:(-shipped[k],k)):
            product=current[sku]
            units=zero=hold=gap=inbound=0
            for v in product['variants']:
                color,size,vid=v['color'],v['size'],v['id']
                row=rows[sku,color,size]
                raw,due,coming=map(quantity,(row['库存'],row['待发货'],row['待入库']))
                net=raw-due
                if (vid in unknown)!=(net<0) or known.get(vid)!=(None if net<0 else net):
                    raise ValueError('色码可用量与展厅快照不一致')
                units+=max(0,net)
                zero+=int(net==0)
                hold+=int(net<0)
                gap+=max(0,-net)
                inbound+=coming
                if net<=0:
                    reason='账面库存为负' if raw<0 else '待发超过账面' if net<0 else '无现货'
                    details.append([brand,sku,color,size,raw,due,coming,net,reason])
            price=quantity(archive[sku]['批发价'],100)
            styles.append([brand,sku,archive[sku]['名称'],shipped[sku],returned[sku],len(product['variants']),
                           units,zero,hold,gap,inbound,other.get(sku),price/100,product['priceFen']/100])
    outside=Counter()
    monday=today-timedelta(days=today.weekday())
    for sale in sales:
        sku=text(sale['款号'])
        if sku not in selected and monday<=sale['日期']<=today:
            p=archive.get(sku)
            brand=text(p['品牌']).upper() if p else ''
            label='缺少商品档案' if not p else brand+' 其他款' if brand in BRANDS else '未归入两品牌'
            outside[label]+=1
    if sum(outside.values())!=metrics['周内未匹配行'] or sum(outside.values())!=result['unmatched']:
        raise ValueError('销售范围核对不一致')
    return styles,sorted(details,key=lambda r:(r[7],r[1])),outside


def sheet(book,name,head,rows):
    ws=book.create_sheet(name)
    ws.freeze_panes='C2'
    for row in [head,*rows]:
        ws.append(row)
        for cell in ws[ws.max_row]:
            if isinstance(cell.value,str):
                cell.data_type='s'
    ws.auto_filter.ref=ws.dimensions
    for i,cell in enumerate(ws[1],1):
        cell.font=Font(color='FFFFFF',bold=True)
        cell.fill=PatternFill('solid',fgColor='23463F')
        ws.column_dimensions[get_column_letter(i)].width=max(17,len(cell.value)*2+6)
    ws.row_dimensions[1].height=26
    return ws


def run(folder):
    if not folder.is_relative_to((ROOT/'erp/private').resolve()):
        raise ValueError('请使用本机私有目录')
    mappings=[json.loads((folder/(b+'-mapping.json')).read_text('utf8')) for b in BRANDS]
    now=datetime.now(CN)
    with reader() as c:
        info=inspect(c,now)
        result=preview(c,info,mappings,now)
        c.execute('SELECT 款号,名称,品牌,批发价 FROM ods_store_product')
        products=c.fetchall()
        c.execute('SELECT 款号,仓库,颜色,尺码,库存,待发货,待入库 FROM ods_store_current_inventory WHERE 当前日期=%s',(now.date(),))
        inventory=c.fetchall()
        c.execute('SELECT 款号,日期,门店,类型,发,欠,数量 FROM ods_store_order_details WHERE 日期 >= %s',
                  (now.date()-timedelta(days=7),))
        sales=c.fetchall()
        clocks=[]
        for title,table in [('款号',GOODS),('库存',INVENTORY),('销售近八个自然日',ORDERS)]:
            recent=table==ORDERS
            clause,args=('',())
            if recent:
                clause,args=' WHERE 日期 >= %s',(now.date()-timedelta(days=7),)
            elif table==INVENTORY:
                clause,args=' WHERE 当前日期 = %s',(now.date(),)
            c.execute(f'SELECT COUNT(*) n,COUNT(更新时间) dated,MIN(更新时间) first_at,MAX(更新时间) last_at FROM {table}'+clause,args)
            r=c.fetchone()
            clocks.append([title,r['n'],r['n']-r['dated'],str(r['first_at']),str(r['last_at'])])
    styles,details,outside=reconcile(mappings,result,inventory,products,sales,now.date())
    book=Workbook()
    book.remove(book.active)
    rows=[['核对时间',now.strftime('%Y-%m-%d %H:%M:%S'),'仅供内部试算。三表更新时间无法证明采集全部完成。'],
          ['销售截至',str(info[ORDERS]['latest']),'本周从周一开始。实发与退货分别列示，未抵扣退货。'],
          ['统计范围',len(styles),'只算拟录入款。其他仓的库存不计入本仓现货。']]
    for brand in BRANDS:
        group=[r for r in styles if r[0]==brand]
        for i,label,note in [(3,'实发件数','按商品品牌统计，门店不决定品牌。'),(4,'退货件数','按退货单数量取正。'),
                             (7,'零现货规格','账面减待发等于零。'),(8,'待核规格','账面减待发小于零，不承诺现货。'),
                             (9,'负数缺口合计','逐规格累加负数的绝对值，不能直接作为补货量。')]:
            rows.append([brand+' '+label,sum(r[i] for r in group),note])
    rows.extend([[k,n,'本周销售明细行数，未纳入以上统计。'] for k,n in sorted(outside.items())])
    ws=sheet(book,'首发核对',['范围','结果','说明'],rows)
    for col,width in [('A',34),('B',25),('C',76)]:
        ws.column_dimensions[col].width=width
    sheet(book,'逐款实发与库存',['品牌','完整款号','品名','本周实发','本周退货','规格数','可确认现货件数','零现货规格','待核规格','负数缺口','待入库','其他仓账面','ERP 批发价','录款价'],styles).column_dimensions['C'].width=35
    sheet(book,'待核和零现货',['品牌','完整款号','颜色','尺码','账面库存','待发货','待入库','账面减待发','原因'],details)
    sheet(book,'采集时间',['数据范围','行数','无更新时间行数','最早更新时间（北京时间）','最近更新时间（北京时间）'],clocks)
    target=folder/now.strftime('首发核对-%Y%m%d-%H%M%S.xlsx')
    with target.open('xb') as file:
        book.save(file)
    print(target.name,rows[3:13:1],dict(outside))


if __name__=='__main__':
    run(Path(sys.argv[1]).resolve())
