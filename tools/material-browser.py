"""Check private import batches with the localhost operator demo only."""
import os, sys, socket, subprocess, json
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

root=Path(__file__).resolve().parents[1]
folder=Path(sys.argv[1]).resolve()
assert folder.is_relative_to(root/'erp/private/素材核对')
summary=(folder/'批次核对.txt').read_text('utf-8-sig').splitlines()[1:]
merged={b:dict(brand=b,products=[],revision='local-only') for b in ('WELOVER','APECTA')}
expected={b:{p['sku']:p for p in json.loads((folder.parent/(b+'-mapping.json')).read_text('utf8'))['products']} for b in merged}
with sync_playwright() as driver:
    browser=driver.chromium.launch()
    for row in summary:
        brand,seq,n,variants,count,_=row.split('\t')
        assert brand in ('WELOVER','APECTA') and seq.isdigit()
        batch=folder/brand/seq
        photos=sorted((batch/'原图').iterdir(),reverse=True)
        assert len(photos)==int(count)
        data=(batch/'录款.txt').read_text('utf-8-sig')
        skus={line.split('\t')[0] for line in data.splitlines()[1:]}
        assert len(skus)==int(n)
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0))
            port=sock.getsockname()[1]
        origin=f'http://127.0.0.1:{port}'
        proc=subprocess.Popen(['node','operations/demo.js'],cwd=root,
            env={**os.environ,'STALL_DEMO_PORT':str(port)},stdout=subprocess.PIPE)
        page=browser.new_page(service_workers='block')
        try:
            assert origin.encode() in proc.stdout.readline()
            page.route('**/*',lambda r:r.continue_() if r.request.url.startswith(origin+'/') else r.abort())
            uploaded=[]
            page.on('response',lambda r:uploaded.append(r.status) if r.url==origin+'/upload' else None)
            def confirm(d):
                local=d.message.startswith('确认发布 '+brand+' 第 ') and d.message.endswith('只影响本地示例。')
                batch_ok=d.message.startswith('将新增 '+n+' 款，共 '+count+' 张图片')
                if page.url==origin+'/' and (local or batch_ok):
                    d.accept()
                else:
                    d.dismiss()
            page.on('dialog',confirm)
            page.goto(origin)
            def click(label):
                page.get_by_role('button',name=label,exact=True).first.click()
                page.wait_for_selector('body:not([aria-busy])',timeout=90000)
            expect(page.get_by_text('本地示例',exact=False).first).to_be_visible()
            if brand=='APECTA': click(brand)
            click('批量录款')
            page.locator('dialog [name=rows]').fill(data)
            page.locator('dialog [type=file]').set_input_files(photos)
            click('检查并导入')
            if page.locator('dialog[open]').count():
                raise ValueError(page.locator('dialog .error').inner_text()[:100])
            assert uploaded==[200]*len(photos),len(uploaded)
            click('预览发布')
            expect(page.locator('.preview-products article')).to_have_count(4+int(n))
            click('确认发布')
            expect(page.get_by_text('已发布',exact=True).first).to_be_visible()
            click('数据同步')
            with page.expect_download() as event:
                click('导出对照表')
            mapping=json.loads(event.value.path().read_text(encoding='utf8'))
            rows=[p for p in mapping['products'] if p['sku'] in skus]
            assert mapping['brand']==brand and len(rows)==int(n)
            assert sum(len(p['variants']) for p in rows)==int(variants)
            for p in rows:
                ref=expected[brand][p['sku']]
                assert ref['priceFen']==p['priceFen']
                specs=lambda item:sorted((v['color'],v['size']) for v in item['variants'])
                assert specs(ref)==specs(p)
            merged[brand]['products'].extend(rows)
            print(brand,seq,n,count,variants,'OK',flush=True)
        finally:
            page.close()
            proc.terminate()
            proc.wait()
    browser.close()
for b,m in merged.items():
    assert len({p['sku'] for p in m['products']})==len(m['products'])>0
    ids=[v['id'] for p in m['products'] for v in p['variants']]
    assert len(set(ids))==len(ids)
    (folder/(b+'-mapping.json')).write_text(json.dumps(m,ensure_ascii=False),'utf8')
