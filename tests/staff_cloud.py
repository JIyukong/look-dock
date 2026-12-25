"""Explicit integration only. Exercise the employee UI using the WeChat IDE test identity.
No browser password login, published site, local HTTP port or real photos.
"""
from pathlib import Path
import json,subprocess,sys,base64,time
from playwright.sync_api import sync_playwright,expect

root=Path(__file__).resolve().parents[1]
stage=root/'output/staging'
if __name__!='__main__' or sys.argv[1:2]!=['--isolated']:
    raise SystemExit('requires explicit --isolated')
proc=subprocess.Popen(['node','tools/staff-ide.js'],cwd=root,stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                      encoding='utf8')
def rpc(data):
    proc.stdin.write(json.dumps(data,ensure_ascii=True)+'\n')
    proc.stdin.flush()
    r=json.loads(proc.stdout.readline())
    if not r['ok']:
        print(data['action'],r.get('code'),r.get('message'),flush=True)
        raise ValueError('cloud request rejected')
    print(data['action'],'OK',flush=True)
    return r['data']

try:
    assert 'edit' in rpc(dict(brand='WELOVER',action='session'))['roles']
    with sync_playwright() as driver:
        browser=driver.chromium.launch()
        page=browser.new_page(viewport={'width':1366,'height':900})
        page.set_default_timeout(15000)
        page.expose_function('testCall',rpc)
        page.on('dialog',lambda d:d.accept())
        page.route('**/transport.js',lambda route:route.fulfill(content_type='text/javascript',body="""
        window.gateway={login:async()=>{},logout:async()=>{},call:testCall,upload:async(brand,file)=>{
          const bytes=await file.arrayBuffer()
          return testCall({action:'upload',brand,data:btoa(String.fromCharCode(...new Uint8Array(bytes)))})
        }}"""))
        page.goto((stage/'web/index.html').as_uri())
        def click(name):
            page.get_by_role('button',name=name,exact=True).first.click()
            page.wait_for_selector('body:not([aria-busy])')
        def check(text):
            expect(page.get_by_text(text,exact=False).first).to_be_visible(timeout=5000)
        page.evaluate('start()')
        check('25195')
        page.evaluate("Promise.all([...document.images].map(im=>im.decode()))")
        page.screenshot(path=root/'output/playwright/staff-cloud.png')
        click('每周回访')
        check('无样本')
        click('数据同步')
        with page.expect_download() as event:
            click('导出对照表')
        m=json.loads(event.value.path().read_text(encoding='utf8'))
        assert m['brand']=='WELOVER'
        def make(mapping,at):
            return dict(brand=mapping['brand'],revision=mapping['revision'],at=at,unknown=[],
                stock=[dict(sku=p['sku'],id=v['id'],available=2 if v['id']=='25195_1M' else 15)
                       for p in mapping['products'] for v in p['variants']],
                shipments=[dict(sku=mapping['products'][0]['sku'],count=8)])
        click('核对快照')
        snap=make(m,int(time.time()*1000)-30000)
        page.locator('dialog [type=file]').set_input_files(dict(name='test.json',mimeType='application/json',
            buffer=json.dumps(dict(snapshot=snap)).encode()))
        click('检查数据')
        check('同步完成')
        other=rpc(dict(brand='APECTA',action='mapping'))
        at=int(time.time()*1000)-10000
        request=dict(action='batch',brand='WELOVER',at=at,snapshots=[make(x,at) for x in (m,other)])
        assert rpc(request)['changed']
        assert not rpc(request)['changed']
        click('商品管理')
        if not page.get_by_text('SLTEST8',exact=False).count():
            click('新增商品')
            for key,value in [('sku','SLTEST8'),('name','测试样衣'),('price','120'),('category','针织')]:
                page.locator(f'dialog [name="{key}"]').fill(value)
            page.locator('dialog [type=file]').set_input_files(str(stage/'WELOVER.png'))
            page.locator('dialog [placeholder=颜色]').fill('白色')
            click('保存草稿')
        check('SLTEST8')
        click('预览发布')
        check('5 款')
        if page.get_by_role('button',name='确认发布').count():
            click('确认发布')
        check('已发布')
        click('历史版本')
        click('恢复到草稿')
        click('商品管理')
        expect(page.locator('#products article')).to_have_count(4)
        click('预览发布')
        click('确认发布')
        check('4 款')
        click('客户管理')
        check('测试城市')
        click('查看')
        check('测试城市')
        if '--revoke-test' in sys.argv:
            click('撤销两个品牌的准入')
            check('已撤权')
        browser.close()
        print('staff cloud integration OK')
finally:
    proc.stdin.close()
    proc.wait(timeout=20)
