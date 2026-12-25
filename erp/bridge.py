"""Read StallBrain ERP exports. No network calls or source writes."""
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path
import argparse
import json
from openpyxl import load_workbook

CN = timezone(timedelta(hours=8))
BRANDS = ('WELOVER', 'APECTA')
PRODUCT = ('款号','品牌','批发价')
SALES = ('款号','日期','类型','发','数量','欠','门店')
STOCK = ('仓库','款号','品牌','颜色','尺码','库存','待发货','待入库','可用库存数')


def rows(file, fields, optional=()):
    book = load_workbook(file, read_only=True, data_only=True)
    try:
        sheet = book.active
        sheet.reset_dimensions()  # StallBrain exports may declare A1 even for multi-column data.
        source = iter(sheet.values)
        for _ in range(8):
            header = next(source, ())
            if all(header.count(k)==1 for k in fields):
                break
        else:
            raise ValueError('无法识别唯一表头，需包含 '+','.join(fields))
        positions = {k:header.index(k) for k in fields}
        positions.update({k:header.index(k) for k in optional if k in header})
        for values in source:
            result = {k:values[i] if i<len(values) else None for k,i in positions.items()}
            if result['款号'] not in (None,'','合计','总计'):
                yield result
    finally:
        book.close()


def text(value):
    if value is None:
        return ''
    if isinstance(value,float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def quantity(value, scale=1):
    try:
        n = Decimal(text(value))*scale
    except InvalidOperation as exc:
        raise ValueError('缺失或错误数量') from exc
    if not n.is_finite() or n!=n.to_integral_value() or abs(n)>10**10:
        raise ValueError('数量精度或范围异常')
    return int(n)


def day(value):
    if isinstance(value,datetime):
        return value.date()
    return date.fromisoformat(text(value).split(' ')[0].replace('/','-'))


def products(records):
    catalog,seen,rejected = {},set(),Counter()
    for row in records:
        sku = text(row['款号'])
        if not sku or sku in seen:
            raise ValueError('空款号或款号重复，禁止合并')
        seen.add(sku)
        brand = text(row['品牌']).upper()
        if brand not in BRANDS:
            rejected['品牌缺失或未识别']+=1
            continue
        price = quantity(row['批发价'],100)
        if price<=0:
            raise ValueError('批发价必须大于零')
        catalog[sku] = {'brand':brand,'priceFen':price}
    if not catalog:
        raise ValueError('无有效品牌款号')
    return catalog,rejected


def check_period(sales, current):
    dates={day(row['日期']) for row in sales}
    completed={current-timedelta(days=n) for n in range(1,current.weekday()+1)}
    if not dates or max(dates)>current or max(dates)<current-timedelta(days=1) or not completed.issubset(dates):
        raise ValueError('销售日期有缺口或超出采集日，请核对是否停业或漏采')


def aggregate(catalog, sales, current):
    monday = current - timedelta(days=current.weekday())
    shipped,returned,metrics = Counter(),Counter(),Counter()
    stores={}
    for row in sales:
        sku=text(row['款号'])
        metrics['读取行']+=1
        sold=day(row['日期'])
        if not monday<=sold<=current:
            continue
        metrics['周内行']+=1
        if sku not in catalog:
            metrics['周内未匹配行']+=1
            continue
        stores.setdefault(sku,set()).add(text(row['门店']))
        sent,owed,total=(quantity(row[k]) for k in ('发','欠','数量'))
        if row['类型']=='销售' and sent>=0 and owed>=0 and sent+owed==total:
            shipped[sku]+=sent
            metrics['周内欠货件数']+=owed
        elif row['类型']=='退货' and total<=0 and sent==owed==0:
            returned[sku]-=total
        else:
            raise ValueError('单据类型或发欠关系异常，停止生成快照')
    metrics['周内跨门店款数']=sum(len(v)>1 for v in stores.values())
    metrics['周内已匹配实发件数']=sum(shipped.values())
    metrics['周内已匹配退货件数']=sum(returned.values())
    return shipped,returned,metrics


def snapshot(catalog, shipment, inventory, mapping, at, warehouses):
    if not warehouses or at.tzinfo is None:
        raise ValueError('需明确可销售仓库及含时区的来源时间')
    brand=mapping['brand']
    if brand not in BRANDS:
        raise ValueError('品牌无效')
    wanted,keys,ids,prices=set(),{},set(),[]
    for item in mapping['products']:
        sku=item['sku']
        if sku in wanted or catalog.get(sku,{}).get('brand')!=brand:
            raise ValueError('在售款缺失、重复或品牌冲突，请核对商品档案')
        wanted.add(sku)
        if item['priceFen']!=catalog[sku]['priceFen']:
            prices.append(sku)
        for v in item['variants']:
            key=(sku,v['color'],v['size'])
            if key in keys or v['id'] in ids:
                raise ValueError('展厅规格重复')
            keys[key]=v['id']
            ids.add(v['id'])
    totals,seen,negative=Counter(),set(),set()
    for row in inventory:
        warehouse=text(row['仓库'])
        sku=text(row['款号'])
        if warehouse not in warehouses or sku not in wanted:
            continue
        if '当前日期' in row and day(row['当前日期'])!=at.astimezone(CN).date():
            raise ValueError('库存日期不符')
        if text(row['品牌']).upper() not in ('',brand):
            raise ValueError('库存品牌与商品档案冲突')
        key=(sku,text(row['颜色']),text(row['尺码']))
        if key not in keys or (key,warehouse) in seen:
            raise ValueError('未知色码或同仓重复记录，请先核对明细粒度')
        seen.add((key,warehouse))
        # ERP 样本可用库存数含待入库。仅扣一次待发货，绝不加上待入库或在途。
        pending=quantity(row['待发货'])
        incoming=quantity(row['待入库'])
        n=quantity(row['库存'])-pending
        if pending<0 or incoming<0 or n+incoming!=quantity(row['可用库存数']):
            raise ValueError('ERP 库存字段口径发生变化，停止同步')
        if n<0:
            negative.add(key)
            continue
        totals[key]+=n
    if not totals:
        raise ValueError('没有匹配到在售款库存，不产生空快照')
    # 缺失规格不补 0。多仓只在每个指定仓都有记录时给出总量。
    stock=[{'id':keys[k],'sku':k[0],'available':n} for k,n in totals.items()
           if k not in negative and all((k,w) in seen for w in warehouses)]
    if not stock:
        raise ValueError('全部规格缺少指定仓库记录')
    matched={r['id'] for r in stock}
    payload={'brand':brand,'at':int(at.timestamp()*1000),'stock':stock,
             'revision':mapping.get('revision'),'unknown':sorted(ids-matched),
             'shipments':[{'sku':sku,'count':shipment[sku]} for sku in sorted(wanted) if shipment[sku]>0]}
    return {'snapshot':payload,'review':{'priceDifferences':prices,'unknownVariants':len(keys)-len(stock),
                                         'negativeVariants':len(negative)}}


def main():
    ap=argparse.ArgumentParser()
    for name in ('products','sales','inventory','mapping','out'):
        ap.add_argument('--'+name,type=Path,required=name in ('products','sales'))
    ap.add_argument('--at',type=datetime.fromisoformat,required=True)
    ap.add_argument('--warehouse',action='append')
    args=ap.parse_args()
    if args.at.tzinfo is None:
        ap.error('来源时间必须包含时区')
    catalog,rejected=products(rows(args.products,PRODUCT))
    sales=list(rows(args.sales,SALES))
    if args.out:
        check_period(sales,args.at.astimezone(CN).date())
    sent,_,metrics=aggregate(catalog,sales,args.at.astimezone(CN).date())
    print(json.dumps({'可归属款数':len(catalog),**rejected,**metrics},ensure_ascii=False))
    if args.out:
        if not all([args.inventory,args.mapping,args.warehouse]):
            ap.error('生成文件前请指定库存表、展厅映射和可销售仓库')
        mapping=json.loads(args.mapping.read_text(encoding='utf-8-sig'))
        if not mapping.get('revision'):
            ap.error('请重新从后台导出含版本的商品对照表')
        result=snapshot(catalog,sent,rows(args.inventory,STOCK,('当前日期',)),mapping,args.at,set(args.warehouse))
        with args.out.open('x',encoding='utf8') as f:
            json.dump(result,f,ensure_ascii=False)


if __name__=='__main__':
    main()
