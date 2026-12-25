"""Read-only audit of ERP Excel exports. Output aggregates only."""
from collections import Counter
from pathlib import Path
from datetime import datetime
import sys
from bridge import rows, text, day, CN, PRODUCT, SALES, STOCK

def inspect(directory):
    def read(name,keys):
        path=directory/(name+'.xlsx')
        print(name,'文件修改时间',datetime.fromtimestamp(path.stat().st_mtime,CN).isoformat())
        return list(rows(path,keys))
    p=read('款号明细',PRODUCT+('类别','库存','上架日期','颜色','尺码'))
    s=read('近30日销售明细',SALES+('颜色','尺码','批次','订单号'))
    i=read('当前库存',STOCK+('在途数',))
    sku=lambda r:text(r['款号'])
    key=lambda r:(sku(r),text(r['颜色']),text(r['尺码']))
    for data,group in ((p,'品牌'),(i,'仓库'),(s,'类型')):
        print('记录',len(data),'款号数',len(set(map(sku,data))), '色码数',len(set(map(key,data))),group,Counter(r[group] for r in data).most_common(10))
        print('缺失',{k:v for k in data[0] if (v:=sum(not text(r[k]) for r in data))})
    catalog={sku(r):text(r['品牌']) for r in p}
    for data in (i,s):
        print('款号未匹配 行/款',sum(sku(r) not in catalog for r in data),len(set(map(sku,data))-catalog.keys()))
        print('无有效品牌 行/款',sum(catalog.get(sku(r)) not in ('WELOVER','APECTA') for r in data),
              len({sku(r) for r in data if catalog.get(sku(r)) not in ('WELOVER','APECTA')}))
    print('批发价无效',sum(not r['批发价'] or float(r['批发价'])<=0 for r in p))
    print('库存品牌',Counter(r['品牌'] for r in i),'档案品牌冲突',sum(bool(catalog.get(sku(r)) and r['品牌'] and catalog[sku(r)]!=r['品牌']) for r in i))
    print('同仓同色码重复行',len(i)-len({(key(r),r['仓库']) for r in i}))
    for k in ('库存','可用库存数','在途数','待发货','待入库'):
        a=[float(r[k]) for r in i if text(r[k])]
        print(k,'总数',sum(a),'负数/零/正数',sum(v<0 for v in a),a.count(0),sum(v>0 for v in a))
    for ks in ([],['待发货'],['待发货','在途数'],['在途数'],['待入库','待发货']):
        print('可用=库存调整',ks,sum(r['可用库存数']==r['库存']+sum((-1 if k=='待发货' else 1)*r[k] for k in ks) for r in i if all(isinstance(r[k],(int,float)) for k in ['库存',*ks])))
    days={day(r['日期']) for r in s}
    print('销售日期',min(days),max(days),len(days),'日','开单门店',Counter(r['门店'] for r in s))
    print('销售行跨品牌门店',sum(bool(catalog.get(sku(r))) and catalog.get(sku(r))!=r['门店'] for r in s))
    print('两店均有销售款号',len(set(sku(r) for r in s if r['门店']=='WELOVER')&set(sku(r) for r in s if r['门店']=='APECTA')))
    for t in set(r['类型'] for r in s):
        a=[r for r in s if r['类型']==t]
        print(t,'件数', {k:sum(r[k] for r in a) for k in ('数量','发','欠')},'发欠关系不等',sum(r['发']+r['欠']!=r['数量'] for r in a))
    print('销售明细色码不在库存表',len(set(map(key,s))-set(map(key,i))))
    print('25195 规格数',sum(sku(r)=='25195' for r in i),'对应品牌',catalog.get('25195'))
    if any(sku(r)=='25195' for r in i):
        print([(r['颜色'],r['尺码'],r['库存'],r['可用库存数'],r['在途数'],r['待发货']) for r in i if sku(r)=='25195'][:15])

if __name__=='__main__':
    inspect(Path(sys.argv[1]) if len(sys.argv)>1 else Path.home()/'Desktop')
