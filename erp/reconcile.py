"""Generate a local review workbook and exercise ERP conversion without uploading."""
from pathlib import Path
from collections import Counter
from datetime import datetime
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter
from bridge import PRODUCT, SALES, STOCK, rows, text, products, aggregate, snapshot, CN, day, BRANDS
import sys


def reconcile(directory,out):
    goods=list(rows(directory/'款号明细.xlsx',PRODUCT+('名称','库存')))
    sales=list(rows(directory/'近30日销售明细.xlsx',SALES+('颜色','尺码')))
    inventory=directory/'当前库存.xlsx'
    inv=list(rows(inventory,STOCK,('当前日期',)))
    asof=datetime.fromtimestamp(inventory.stat().st_mtime,CN)
    catalog,rejected=products(goods)
    names={text(r['款号']):r['名称'] for r in goods}
    def sku(r):return text(r['款号'])
    def net(r):return r['库存']-r['待发货']
    assert all(r['可用库存数']==net(r)+r['待入库'] for r in inv)
    assert all(sum(x['库存'] for x in inv if sku(x)==sku(r))==r['库存'] for r in goods)
    dates={day(r['日期']) for r in sales}
    sent,ret,metrics=aggregate(catalog,sales,max(dates))
    totals=Counter()
    for r in sales:
        if r['类型']=='销售':totals[sku(r)]+=r['发']
    print('周内审计',dict(metrics))
    checks=[]
    for brand in BRANDS:
        mapped={k:{'sku':k,'priceFen':v['priceFen'],'variants':[]} for k,v in catalog.items() if v['brand']==brand}
        for j,r in enumerate(inv):
            if r['仓库']==brand and sku(r) in mapped:
                mapped[sku(r)]['variants'].append({'id':'test'+str(j),'color':text(r['颜色']),'size':text(r['尺码'])})
        assert all(p['variants'] for p in mapped.values())
        converted=snapshot(catalog,sent,inv,{'brand':brand,'products':list(mapped.values())},asof,{brand})
        usable=converted['snapshot']['stock']
        checks.append([brand,len(mapped),sum(len(p['variants']) for p in mapped.values()),len(usable),
                       sum(row['available']>0 for row in usable),converted['review']['negativeVariants'],
                       sum(totals[k] for k in mapped)])
    print('主仓试算',checks)
    book=Workbook()
    book.remove(book.active)
    def table(title,note,headers,values,widths):
        sh=book.create_sheet(title)
        sh.sheet_view.showGridLines=False
        sh.freeze_panes='B4'
        sh.append([title])
        sh.append([note])
        sh.append(headers)
        for row in values:sh.append(row)
        for i,width in enumerate(widths,1):
            sh.column_dimensions[get_column_letter(i)].width=width
        for i in [1,2]:
            sh.merge_cells(start_row=i,start_column=1,end_row=i,end_column=len(headers))
        for n,row in enumerate(sh.rows,1):
            sh.row_dimensions[n].height={1:36,2:50,3:29}.get(n,24)
            for cell in row:
                if cell.data_type=='f':cell.data_type='s'
                cell.fill=PatternFill('solid',fgColor='161616' if n==1 else 'E9EDF0' if n==3 else 'F3F5F6' if n%2==0 else 'FFFFFF')
                cell.font=Font(name='Microsoft YaHei',size=15 if n==1 else 10,bold=n in (1,3),color='FFFFFF' if n==1 else '202326')
                cell.alignment=Alignment(vertical='center',horizontal='left' if cell.column==1 or n<=2 else 'center',wrap_text=n==2,indent=1)
        sh.auto_filter.ref='A3:'+get_column_letter(len(headers))+str(sh.max_row)
    table('品牌核对','销售日期 '+str(min(dates))+' 至 '+str(max(dates))+'。仅试算与品牌同名的仓库，库存表无快照日期，文件修改时间为 '+str(asof.date())+'。可核规格包括零库存。实发未扣退货，不代表成交。', 
          ['品牌','款数','同名仓规格','可核规格','有现货','负数待核','期间实发'],checks,[21,13,17,16,16,16,18])
    blank=sorted([r for r in goods if not text(r['品牌'])],key=lambda r:-totals[sku(r)])
    table('待补品牌','优先核对有实际发货的款号。品牌未确认前，不将这些款式计入任一品牌榜单。最后一列可填写归属，原始 ERP 未修改。',
          ['款号','品名','账面库存','期间实发','确认品牌'],[[sku(r),r['名称'],r['库存'],totals[sku(r)],''] for r in blank],[20,30,15,16,20])
    def detail(r):
        return [sku(r),names[sku(r)],r['仓库'],r['颜色'],r['尺码'],r['库存'],r['待发货'],r['待入库'],r['可用库存数'],net(r)]
    head=['款号','品名','仓库','颜色','尺码','库存','待发货','待入库','ERP 可用','扣待发后']
    widths=[16,23,18,16,11,11,12,12,14,14]
    table('待入库影响','扣待发后已无现货，但 ERP 可用仍为正。现货展示不能包含待入库。',head,
          [detail(r) for r in inv if net(r)<=0<r['可用库存数']],widths)
    table('主仓负数','仅列品牌同名仓。库存减去待发货为负，需档口核实，不直接向客户承诺现货或到期。',head,
          [detail(r) for r in inv if catalog.get(sku(r),{}).get('brand')==r['仓库'] and net(r)<0],widths)
    table('跨仓有货','归属品牌与仓库不同，且该仓库存为正。未确认调拨规则前，不计入本品牌可供现货。',head+['归属品牌'],
          [detail(r)+[catalog[sku(r)]['brand']] for r in inv if sku(r) in catalog and catalog[sku(r)]['brand']!=r['仓库'] and r['库存']>0],widths+[18])
    table('其他品牌','商品档案已注明其他品牌，暂不进入双品牌展厅。',['款号','品名','品牌','期间实发'],
          [[sku(r),r['名称'],r['品牌'],totals[sku(r)]] for r in goods if text(r['品牌']) and r['品牌'] not in BRANDS],[20,30,24,20])
    out.parent.mkdir(exist_ok=True,parents=True)
    with out.open('xb') as fp:book.save(fp)
    print([(sh.title,sh.max_row-3) for sh in book])


if __name__=='__main__':
    reconcile(Path(sys.argv[1]),Path(sys.argv[2]))
