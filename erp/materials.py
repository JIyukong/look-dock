from erp.rds import reader,inspect,preview,BRANDS,CN,datetime,GOODS,INVENTORY
from collections import defaultdict
from pathlib import Path
import json,hashlib
from PIL import Image
from html import escape
from openpyxl import Workbook
from openpyxl.styles import Font,PatternFill
from openpyxl.utils import get_column_letter

SIZES=('XXS','XS','S','M','L','XL','XXL','XXXL','4XL','5XL','均码')

def size_order(value):
    size=str(value).strip().upper()
    if size in SIZES:
        return (0,SIZES.index(size))
    if size.isdigit():
        return (1,int(size))
    return (2,size)

def consistent_options(product, rows):
    # 款号表只有两个独立列表，不能据此推断每种颜色都有全部尺码。
    for key in ('颜色','尺码'):
        defined={v.strip() for v in (product[key] or '').split(',') if v.strip()}
        if not defined or defined!={r[key] for r in rows}:
            return False
    return True

def build(folder,base,hold):
    dirs=sorted(d for d in folder.iterdir() if d.is_dir())
    files={}
    for d in dirs:
        images=sorted((p for p in d.iterdir() if p.suffix.lower() in ('.jpg','.jpeg','.png','.webp')),key=lambda p:(not p.name.startswith('模特图'),p.name))
        for p in images:
            with Image.open(p) as img:
                img.verify()
        files[d.name]=images
    now=datetime.now(CN)
    by=defaultdict(list)
    stock=defaultdict(list)
    maps={b:dict(brand=b,products=[],revision='local-only') for b in BRANDS}
    with reader() as c:
        info=inspect(c,now)
        c.execute('SELECT 款号,品牌,名称,类别,批发价,库存,颜色,尺码 FROM ods_store_product')
        for row in c.fetchall():
            by[row['款号'][4:]].append(row)
        c.execute('SELECT 款号,仓库,品牌,颜色,尺码,库存,待发货,待入库,可用库存数 FROM ods_store_current_inventory WHERE 当前日期=%s',(now.date(),))
        for row in c.fetchall():
            stock[row['款号']].append(row)
        items=[]
        for short,images in files.items():
            matches=by.get(short,[])
            if len(matches)!=1 or matches[0]['品牌'] not in maps or not images:
                items.append((short,'待核',{},[],False))
                continue
            row=matches[0]
            sku,b=row['款号'],row['品牌']
            own=[s for s in stock[sku] if s['仓库']==b]
            if not own or not row['批发价'] or row['批发价']<=0:
                items.append((short,'待核',row,[],False))
                continue
            if not consistent_options(row,own):
                items.append((short,'待核',dict(row,reason='款号表与本仓颜色或尺码不一致'),[],False))
                continue
            variants=[]
            for s in sorted(own,key=lambda x:(x['颜色'],size_order(x['尺码']))):
                key=json.dumps([b,sku,s['颜色'],s['尺码']],ensure_ascii=False)
                variants.append(dict(id=hashlib.sha256(key.encode()).hexdigest()[:32],color=s['颜色'],size=s['尺码']))
            maps[b]['products'].append(dict(sku=sku,priceFen=int(row['批发价']*100),variants=variants))
            items.append((short,b,row,variants,len(stock[sku])!=len(own)))
        result=preview(c,info,list(maps.values()),now)
    out=base/now.strftime('%Y%m%d-%H%M%S')
    out.mkdir(parents=True,exist_ok=False)
    avail={};sales={}
    for x in result['outputs']:
        s=x['snapshot']
        b=s['brand']
        (out/(b+'-mapping.json')).write_text(json.dumps(maps[b],ensure_ascii=False),'utf8')
        avail.update({i['id']:i['available'] for i in s['stock']})
        sales.update({i['sku']:i['count'] for i in s['shipments']})
        print(b,len(maps[b]['products']),len(s['stock']),len(s['unknown']),len(s['shipments']),sum(i['count'] for i in s['shipments']))
    wb=Workbook()
    ws=wb.active
    ws.title='款号核对'
    ws.append(['预览分组','素材短号','ERP 款号','ERP 品牌','品名','类别','批发价','图片数','本仓色码','待核色码','本周实发','说明'])
    detail=wb.create_sheet('本仓规格')
    detail.append(['品牌','ERP 款号','颜色','尺码','可用现货'])
    sections=defaultdict(list)
    for short,b,r,variants,cross in items:
        sku=r.get('款号','')
        group='备选' if short in hold and b=='APECTA' else b
        missing=sum(v['id'] not in avail for v in variants)
        note=r.get('reason','未匹配，暂不关联') if b=='待核' else '跨仓，仅计品牌仓' if cross else ''
        ws.append([group,short,sku,r.get('品牌'),r.get('名称'),r.get('类别'),r.get('批发价'),len(files[short]),len(variants),missing,sales.get(sku,0) if variants else None,note])
        for v in variants:
            detail.append([b,sku,v['color'],v['size'],avail.get(v['id'],'待核')])
        if not files[short]:continue
        photos=''.join('<a href="'+p.as_uri()+'" target="_blank"><img loading="lazy" src="'+p.as_uri()+'"></a>' for p in files[short])
        sections[group].append('<article><div>'+photos+'</div><b>'+escape(short)+'　'+escape(r.get('名称') or '')+'</b><p>'+escape(sku)+' · '+str(len(files[short]))+' 张　'+note+'</p></article>')
    for tab in wb:
        tab.freeze_panes='C2'
        tab.auto_filter.ref=tab.dimensions
        for cell in tab[1]:
            cell.fill=PatternFill('solid',fgColor='202020')
            cell.font=Font(color='FFFFFF',bold=True)
            tab.column_dimensions[get_column_letter(cell.column)].width=29 if cell.value in ['说明','品名'] else 18
        for line in tab.iter_rows(min_row=2):
            for cell in line:
                if isinstance(cell.value,str):cell.data_type='s'
    wb.save(out/'素材与库存核对.xlsx')
    page='''<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>StallLook · 素材核对</title>
    <style>body{margin:0;font:15px Arial,sans-serif;color:#161616}nav{background:#111;position:sticky;top:0;padding:20px 3%;z-index:1}nav a{margin-right:4%;color:white;text-decoration:none;font-weight:bold}main{margin:3%}h2{scroll-margin:78px;font-size:28px}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(275px,100%),1fr));gap:24px 12px}article{min-width:0}div{display:flex;overflow:auto;scroll-snap-type:x mandatory;margin-bottom:12px}div a{min-width:100%;scroll-snap-align:start}img{width:100%;aspect-ratio:3/4;object-fit:cover;background:#eee;display:block}p{color:#666;font-size:13px}</style>'''
    page+='<nav>'+''.join(f'<a href="#{b}">{b} {len(sections[b])}</a>' for b in sections)+'</nav><main><p>内部核对 · 横滑看同款，点击看原图。保留 D 盘原始目录。</p>'
    for b in (*BRANDS,'备选','待核'):
        if sections[b]:page+=f'<h2 id="{b}">{b} · {len(sections[b])}</h2><section>' + ''.join(sections[b])+'</section>'
    (out/'双品牌素材预览.html').write_text(page+'</main></html>','utf8')
    print(out,dict((k,len(v)) for k,v in sections.items()),info[INVENTORY]['stamp'])
if __name__=='__main__':
    build(Path('D:/款号素材'),Path('erp/private/素材核对'),{'289013','25217'})
