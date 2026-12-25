"""Verify the existing ERP collector's completed rolling batch. Never run the collector."""
from collections import Counter
from datetime import datetime, timedelta
from pathlib import Path
import json
import re
import sys
import warnings

from .bridge import PRODUCT, STOCK, SALES, rows, day, quantity, text
from .daily import SourceError
from .rds import CN, ROOT, GOODS, INVENTORY, ORDERS, reader, inspect, preview

COLLECTOR=ROOT.parent/'YiShou_projects'/'Yishou_update_fahuodan'
FILES={'inventory':'inventory.xlsx','goods':'goods_list.xlsx','sales':'sales_details.xlsx'}
LOG=re.compile(r'^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) \[(INFO|ERROR)\] \[main.log:run_daily_sync:\d+\] (.*)$')


def completion(lines, now):
    """Only today's scheduled 30-day range. Manual backfills never certify a batch."""
    period=f"{now.date()-timedelta(days=30)}至{now.date()-timedelta(days=1)}"
    start=end=None
    counts={}
    tracking=False
    for line in lines:
        match=LOG.fullmatch(line.rstrip())
        if not match:
            continue
        stamp,level,msg=match.groups()
        if msg.startswith('ERP每日数据同步开始:'):
            if tracking:
                raise SourceError('ERP 采集任务交叠，请核对批次')
            tracking=msg=='ERP每日数据同步开始: 数据集=inventory,goods,sales, 销售范围='+period
            if tracking:
                start=datetime.fromisoformat(stamp).replace(tzinfo=CN)
                end=None
                counts={}
            continue
        if not tracking:
            continue
        if level=='ERROR':
            tracking=False
            continue
        write=re.fullmatch(r'(inventory|goods|sales)写入ODS完成: (\d+)行',msg)
        if write:
            if write[1] in counts:
                raise SourceError('本批次出现重复写入记录')
            counts[write[1]]=int(write[2])
        if msg=='ERP每日数据同步全部成功':
            end=datetime.fromisoformat(stamp).replace(tzinfo=CN)
            tracking=False
    if not end or set(counts)!=set(FILES) or min(counts.values())<=0:
        raise SourceError('尚未确认今天三张表全部写入成功')
    if not (start.date()==now.date() and start<=end<=now and now-start<=timedelta(hours=12)):
        raise SourceError('采集时间异常或超出有效期')
    return start,end,counts


def state(base,now):
    log=base/'logs'/f'main_{now.date()}.log'
    with log.open(encoding='utf-8-sig') as stream:
        start,end,counts=completion(stream,now)
    stamps={}
    for key,name in FILES.items():
        file=base/'data'/'erp_latest'/name
        stat=file.stat()
        if not start.timestamp()<=stat.st_mtime<end.timestamp()+1 or not stat.st_size:
            raise SourceError('导出文件与成功批次时间不符')
        stamps[key]=(stat.st_mtime_ns,stat.st_size,stat.st_ino)
    return start,end,counts,stamps


def normalized(table,records,wanted):
    result=Counter()
    for row in records:
        sku=text(row['款号'])
        if table==GOODS:
            if sku in wanted:
                result[sku,text(row['品牌']),quantity(row['批发价'],100),quantity(row['库存'])]+=1
        elif table==INVENTORY:
            result[tuple(text(row[k]) for k in STOCK[:5])+tuple(quantity(row[k]) for k in STOCK[5:])]+=1
        else:
            # ODS merges lines for the same batch. Compare the actual business totals.
            key=(sku,day(row['日期']),text(row['门店']),text(row['类型']))
            for k in ('数量','发','欠'):
                result[key+(k,)]+=quantity(row[k])
    return dict(result)


def crosscheck(table,exported,stored,wanted,count):
    if table==ORDERS and len(stored)>count:
        # Historical ODS placeholders absent from the current export. Never ignore a listed SKU.
        keys={(text(r['款号']),day(r['日期']),text(r['门店']),text(r['类型'])) for r in exported}
        def placeholder(r):
            sku=text(r['款号'])
            return (sku and sku not in wanted and
                    (sku,day(r['日期']),text(r['门店']),text(r['类型'])) not in keys and
                    all(r[k] is not None and str(r[k]).strip() and quantity(r[k])==0 for k in ('数量','发','欠')))
        stored=[r for r in stored if not placeholder(r)]
    if table==GOODS:
        if len(exported)!=count or not wanted.issubset({text(r['款号']) for r in exported}):
            raise SourceError('当批款号表未覆盖全部在售款','PRODUCTS')
    elif len(stored)!=count:
        raise SourceError('数据库行数与当批写入记录不一致','BALANCE')
    if normalized(table,exported,wanted)!=normalized(table,stored,wanted):
        raise SourceError('当批导出与数据库的业务数据不一致','BALANCE')


def verified(mappings,now,base=COLLECTOR):
    initial=state(base,now)
    start,end,counts,_=initial
    wanted={p['sku'] for mapping in mappings for p in mapping['products']}
    exported={}
    definitions=[('goods',GOODS,PRODUCT+('库存',)),('inventory',INVENTORY,STOCK),('sales',ORDERS,SALES)]
    with warnings.catch_warnings():
        warnings.filterwarnings('ignore',message='Workbook contains no default style.*')
        for key,table,fields in definitions:
            exported[table]=list(rows(base/'data'/'erp_latest'/FILES[key],fields))
    with reader() as c:
        info=inspect(c,now)
        result=preview(c,info,mappings,now)
        if not start.timestamp()<=result['at']/1000<end.timestamp()+1:
            raise SourceError('库存更新时间与采集批次不符')
        if info[ORDERS]['latest']!=now.date()-timedelta(days=1):
            raise SourceError('销售截止日与采集范围不符','PERIOD')
        for key,table,fields in definitions:
            query='SELECT '+','.join(fields)+' FROM '+table
            if table==INVENTORY:
                c.execute(query+' WHERE 当前日期=%s',(now.date(),))
            elif table==ORDERS:
                c.execute(query+' WHERE 日期 >= %s',(now.date()-timedelta(days=30),))
            else:
                c.execute(query)
            crosscheck(table,exported[table],c.fetchall(),wanted,counts[key])
    if initial!=state(base,now) or datetime.now(CN).date()!=now.date():
        raise SourceError('核对期间采集批次或日期已改变')
    result['batchReview']={'completedAt':int(end.timestamp()*1000),'written':counts,
                           'exportedSales':len(exported[ORDERS]),'styles':len(wanted)}
    return result


if __name__=='__main__':
    try:
        print(json.dumps(verified(json.load(sys.stdin),datetime.now(CN)),ensure_ascii=False))
    except Exception as exc:
        safe=isinstance(exc,SourceError)
        print(json.dumps(dict(error=str(exc) if safe else '无法核对采集日志、导出文件或数据库',
                              code=exc.code if safe else 'SOURCE'),ensure_ascii=False))
        sys.exit(1)
