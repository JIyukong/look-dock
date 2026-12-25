"""Build both brands from a single fresh ERP export, locally and without modifying originals."""
import sys
import json
from datetime import datetime, timedelta
from pathlib import Path
from .bridge import CN, BRANDS, PRODUCT, SALES, STOCK, rows, products, aggregate, snapshot, check_period, text

SOURCES = ('商品款号','销售明细','当前库存')
EXPORTS = ('款号明细.xlsx','近30日销售明细.xlsx','当前库存.xlsx')
MISSING = dict(zip(SOURCES,('PRODUCTS','SALES','STOCK')))


class SourceError(ValueError):
    """Safe operational error, without raw ERP values."""
    def __init__(self,message,code='TIME'):
        super().__init__(message)
        self.code=code


def collect(base, now):
    found = {}
    flat = any((base / name).is_file() for name in EXPORTS)
    if flat and any((base / label).is_dir() for label in SOURCES):
        raise SourceError('请把手动导出的表格与自动采集目录分开','SOURCE')
    for label,name in zip(SOURCES,EXPORTS):
        if flat:
            path = base / name
            if not path.is_file():
                raise SourceError('缺少今天的' + label,MISSING[label])
            if (base / ('~$'+name)).exists():
                raise SourceError(label+' 正在编辑，请先关闭表格','SOURCE')
        else:
            parent = base / label / now.date().isoformat()
            paths = sorted(parent.glob(label + '_[0-9][0-9][0-9][0-9][0-9][0-9].xlsx'))
            if not paths:
                raise SourceError('缺少今天的' + label,MISSING[label])
            path = paths[-1]
        stat = path.stat()
        finished = datetime.fromtimestamp(stat.st_mtime,CN)
        if not flat:
            stamp = datetime.strptime(path.stem[-6:], '%H%M%S').time()
            started = datetime.combine(now.date(),stamp,tzinfo=CN)
            if not started-timedelta(seconds=2)<=finished<=started+timedelta(minutes=30):
                raise SourceError(label + ' 文件时间与采集批次不符')
        if not stat.st_size or finished.date()!=now.date():
            raise SourceError(label + ' 文件时间与采集批次不符')
        if not timedelta(seconds=3)<=now-finished<=timedelta(hours=12):
            raise SourceError(label + ' 文件尚未稳定或已过时')
        found[label]=(path,finished,stat.st_size)
    times=[s[1] for s in found.values()]
    if max(times)-min(times)>timedelta(minutes=90):
        raise SourceError('三份文件相隔超过 90 分钟，拒绝混合导入')
    return found


def convert(base, mappings, now):
    now=now.astimezone(CN)
    batch=collect(base,now)
    stamp=batch['当前库存'][1]
    goods=list(rows(batch['商品款号'][0],PRODUCT,('库存',)))
    sales=list(rows(batch['销售明细'][0],SALES))
    stock=list(rows(batch['当前库存'][0],STOCK,('当前日期',)))
    result=convert_rows(goods,sales,stock,mappings,stamp,now)
    if collect(base,now)!=batch:
        raise ValueError('读取期间 ERP 文件被更新，请重试')
    return result


def convert_rows(goods,sales,stock,mappings,stamp,now):
    for data,code in [(goods,'PRODUCTS'),(stock,'STOCK'),(sales,'SALES')]:
        if not data:
            raise SourceError('数据未齐，暂不生成快照',code)
    catalog,_=products(goods)
    try:
        check_period(sales,now.date())
    except ValueError as exc:
        raise SourceError('销售明细日期无法覆盖本周，请核对是否停业或漏采','PERIOD') from exc
    sent,_,metrics=aggregate(catalog,sales,now.date())
    if '库存' in goods[0]:
        from .bridge import quantity
        totals={}
        for r in stock:
            sku=text(r['款号'])
            totals[sku]=totals.get(sku,0)+quantity(r['库存'])
        if any(totals.get(text(g['款号']))!=quantity(g['库存']) for g in goods if text(g['款号']) in catalog):
            raise SourceError('商品档案与库存表数量不一致，请核对同一批次','BALANCE')
    output=[]
    if len(mappings)!=len(BRANDS) or set(m['brand'] for m in mappings)!=set(BRANDS):
        raise ValueError('需要两个品牌的已发布规格对照')
    for mapping in mappings:
        brand=mapping['brand']
        known={(text(r['款号']),text(r['颜色']),text(r['尺码'])) for r in stock if text(r['仓库'])==brand}
        if any((p['sku'],v['color'],v['size']) not in known
               for p in mapping['products'] for v in p['variants']):
            raise SourceError(brand+' 规格缺行，阻止不完整快照','COVERAGE')
        result=snapshot(catalog,sent,stock,mapping,stamp,{brand})
        output.append(result)
    return {'at':int(stamp.timestamp()*1000),'outputs':output,'unmatched':metrics['周内未匹配行']}


if __name__=='__main__':
    sys.stdin.reconfigure(encoding='utf8')
    sys.stdout.reconfigure(encoding='utf8')
    try:
        data=json.load(sys.stdin)
        print(json.dumps(convert(Path(sys.argv[1]),data,datetime.now(CN)),ensure_ascii=False))
    except Exception as err:
        # 不在调度日志输出原始资料或本地路径。
        print(json.dumps({'error':str(err) if isinstance(err,SourceError) else '采集文件解析或校验失败',
                          'code':err.code if isinstance(err,SourceError) else 'SOURCE'},ensure_ascii=False))
        sys.exit(2)
