"""Exercise only the isolated localhost simulator. Never connect to CloudBase."""
import os, subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from socket import socket

root=Path(__file__).resolve().parents[1]
out=root/'output'/'playwright'
out.mkdir(parents=True,exist_ok=True)
with socket() as sock:
    sock.bind(('127.0.0.1',0))
    port=sock.getsockname()[1]
proc=subprocess.Popen(['node','operations/demo.js'],cwd=root,env={**os.environ,'STALL_DEMO_PORT':str(port)},stdout=subprocess.PIPE)
try:
    assert proc.stdout.readline()
    with sync_playwright() as driver:
        browser=driver.chromium.launch()
        page=browser.new_page(viewport={'width':1366,'height':900})
        page.set_default_timeout(4500)
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('dialog',lambda d:d.accept())
        page.goto(f'http://127.0.0.1:{port}')
        expect(page.locator('#stockAlerts')).to_contain_text('APECTA · 尚未收到库存')
        def click(name):
            page.get_by_role('button',name=name,exact=True).first.click()
            page.wait_for_selector('body:not([aria-busy])')
        def check(text):
            expect(page.get_by_text(text,exact=False).first).to_be_visible()
        def shot(name):
            page.evaluate("Promise.all([...document.images].map(im=>im.decode()))")
            page.locator('#toast').evaluate("node=>node.textContent=''")
            page.screenshot(path=out/f'admin-{name}.png')
        def fill(key,value):
            page.locator(f'dialog [name="{key}"]').fill(value)
        check('本地示例')
        if os.environ.get('STALL_LOCAL_FOLDERS'):
            for label in ('WELOVER','APECTA'):
                click(label)
                click('批量录款')
                page.locator('#skuFolder').set_input_files(str(Path(os.environ['STALL_LOCAL_FOLDERS']).resolve()/label))
                expect(page.locator('#folderStatus')).to_contain_text('尚未上传')
                print(page.locator('#folderStatus').inner_text())
                expected=page.locator('#folderStatus').inner_text()
                page.locator('dialog').get_by_text('关闭',exact=True).click()
                if os.environ.get('STALL_RAW_IMAGES'):
                    click('批量录款')
                    page.locator('#skuIndex').set_input_files(str(Path(os.environ['STALL_LOCAL_FOLDERS']).resolve()/'电脑录款索引.json'))
                    page.locator('#skuFolder').set_input_files(os.environ['STALL_RAW_IMAGES'])
                    expect(page.locator('#folderStatus')).to_have_text(expected,timeout=30000)
                    print('Originals verified',label)
                    page.locator('dialog').get_by_text('关闭',exact=True).click()
            click('WELOVER')
        shot('products')
        click('批量下架')
        page.locator('dialog [value=W0]').check()
        page.locator('dialog [value=W1]').check()
        click('更新草稿')
        check('【下架】W0')
        click('预览发布')
        check('下架 2 款，隐藏 2 套搭配')
        expect(page.locator('.preview-products article')).to_have_count(2)
        check('米灰 M')
        check('¥128.00')
        shot('shelf')
        click('商品管理')
        click('重新上架')
        page.locator('dialog [value=W0]').check()
        page.locator('dialog [value=W1]').check()
        click('更新草稿')
        expect(page.get_by_text('【下架】W0',exact=False)).to_have_count(0)
        # A legacy product has no role selection until explicitly confirmed.
        edit=page.locator('#products [data-action=product][data-id=W1]')
        edit.click()
        expect(page.locator('#roles input:checked')).to_have_count(0)
        page.locator('#roles [name=cover]').nth(1).check()
        page.locator('#roles [name=colorPhoto]').first.check()
        chosen=page.locator('#roles img').nth(1).get_attribute('src')
        click('保存草稿')
        expect(page.locator('dialog')).not_to_be_visible()
        edit.click()
        expect(page.locator('#roles [name=cover]').first).to_be_checked()
        expect(page.locator('#roles [name=colorPhoto]').nth(1)).to_be_checked()
        expect(page.locator('#roles img').first).to_have_attribute('src',chosen)
        click('关闭')
        click('新增商品')
        fill('sku','W888')
        fill('name','样衣')
        fill('price','169')
        fill('category','针织')
        page.locator('dialog [type=file]').set_input_files(str(root/'交互原型/assets/0.jpg'))
        page.locator('#roles [name=cover]').check()
        page.locator('#roles [name=colorPhoto]').check()
        page.locator('dialog [placeholder=颜色]').fill('白色')
        click('保存草稿')
        check('W888')
        click('穿搭画册')
        click('新增穿搭')
        page.locator('dialog [type=file]').set_input_files([str(root/f'交互原型/assets/{n}.jpg') for n in (3,0,1)])
        page.locator('dialog [value=W888]').check()
        page.locator('dialog [value=W1]').check()
        click('保存草稿')
        check('W888 / W1')
        click('预览发布')
        check('5 款')
        expect(page.locator('.triptych img')).to_have_count(3)
        for photo in page.locator('.pair img').all():
            frame=photo.bounding_box()
            assert abs(frame['width']/frame['height']-.75)<.01,frame
        sizes=page.evaluate("""async()=>{
            const canvas=document.createElement('canvas')
            canvas.width=1800
            canvas.height=2400
            const source=await new Promise(done=>canvas.toBlob(done,'image/jpeg',1))
            const optimized=await mobilePhoto(new File([source],'photo.jpg',{type:source.type}))
            const result=await createImageBitmap(optimized)
            return [result.width,result.height,source.size,optimized.size]
        }""")
        assert sizes[:2]==[1536,2048] and sizes[3]<sizes[2],sizes
        shot('publish')
        click('确认发布')
        check('已发布')
        click('历史版本')
        click('恢复到草稿')
        click('商品管理')
        expect(page.locator('#products article')).to_have_count(4)
        click('批量录款')
        fill('rows','Q7\t长裤\t裤装\t128\t米白\t#edddee\tS,M,L')
        page.locator('dialog [name=files]').set_input_files({'name':'Q7@1.jpg','mimeType':'image/jpeg','buffer':(root/'交互原型/assets/1.jpg').read_bytes()})
        click('检查并导入')
        check('Q7')
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            folder=Path(tmp)/'WELOVER'
            images=folder/'01'/'原图'
            images.mkdir(parents=True)
            (images.parent/'录款.txt').write_text('00123\t衬衣\t上装\t118\t蓝\t#123456\tS,M',encoding='utf8')
            (images/'00123@1.jpg').write_bytes((root/'交互原型/assets/1.jpg').read_bytes())
            (images/'00123@2.jpg').write_bytes((root/'交互原型/assets/0.jpg').read_bytes())
            page.evaluate("""()=>{
                const send=gateway.upload,request=gateway.call
                window.attempts=[]; window.writes=0
                gateway.call=async data=>{
                    if(data.action==='save')window.writes++
                    return request(data)
                }
                gateway.upload=async (brand,file)=>{
                    window.attempts.push(file.name)
                    if(window.attempts.length===2)throw Error('模拟网络中断')
                    return send(brand,file)
                }
            }""")
            click('批量录款')
            page.locator('#skuFolder').set_input_files(folder)
            check('1 款 · 2 张图 · 2 个规格')
            click('检查并导入')
            check('已确认 1 / 2 张')
            assert page.evaluate('window.writes')==0
            click('继续上传')
            assert page.evaluate('window.attempts')==['00123@1.jpg','00123@2.jpg','00123@2.jpg']
            assert page.evaluate('window.writes')==1
            check('00123')
            import json, hashlib
            idx=Path(tmp)/'index.json'
            original=Path(tmp)/'素材'/'01234'
            original.mkdir(parents=True)
            data=(images/'00123@1.jpg').read_bytes()
            idx.write_text(json.dumps(dict(version=1,brands=dict(
                WELOVER=dict(text='ABCD01234\t上衣\t上装\t118\t蓝\t#123456\tS,M',
                             styles=[dict(sku='ABCD01234',images=[hashlib.sha256(data).hexdigest()])]),
                APECTA=dict(styles=[])))),encoding='utf8')
            (original/'备注.txt').write_text('skip')
            for payload in (None,b'changed',data):
                if payload:
                    (original/'模特图_01.jpg').write_bytes(payload)
                click('批量录款')
                page.locator('#skuIndex').set_input_files(idx)
                page.locator('#skuFolder').set_input_files(original.parent)
                if payload==data:
                    check('1 款 · 1 张图 · 2 个规格')
                    click('检查并导入')
                    check('ABCD01234')
                else:
                    check('01234 原图缺失或已变化')
                    expect(page.locator('dialog .actions button')).to_be_disabled()
                    page.locator('dialog').get_by_text('关闭',exact=True).click()
            click('APECTA')
            click('批量录款')
            page.locator('#skuFolder').set_input_files(folder)
            check('请选取名为 APECTA')
            expect(page.locator('dialog .actions button')).to_be_disabled()
            page.locator('dialog').get_by_text('关闭',exact=True).click()
        check('A001')
        click('客户管理')
        click('生成邀请码')
        expect(page.locator('dialog strong')).to_have_text(__import__('re').compile('^[0-9A-F]{12}$'))
        code=page.locator('dialog strong').inner_text()
        click('关闭')
        click('邀请码记录')
        expect(page.locator('dialog')).not_to_contain_text(code)
        row=page.locator('dialog tr').filter(has_text=code[-4:]).first
        row.get_by_role('button',name='作废').click()
        expect(row).to_contain_text('已作废')
        click('关闭')
        click('查看')
        check('款号 25195')
        check('*******0000')
        click('查看手机号')
        check('13800000000')
        click('更正客户资料')
        expect(page.locator('dialog')).not_to_contain_text('13800000000')
        expect(page.locator('[name="newPhone"]')).to_have_value('')
        page.locator('[name="city"]').fill('模拟新城市')
        page.locator('[name="newPhone"]').fill('13900001234')
        click('确认更正')
        check('模拟新城市')
        click('查看')
        check('*******1234')
        check('款号 25195')
        expect(page.locator('body')).not_to_contain_text('13900001234')
        click('撤销两个品牌的准入')
        check('已撤权')
        expect(page.locator('body')).not_to_contain_text('13800000000')
        click('每周回访')
        check('无样本')
        expect(page.locator('#weekly tr')).to_have_count(8)
        check('本周进行中')
        shot('weekly')
        click('数据同步')
        check('导出对照表')
        with page.expect_download() as event:
            click('导出对照表')
        mapping=__import__('json').loads(event.value.path().read_text(encoding='utf8'))
        assert mapping['brand']=='APECTA' and len(mapping['products'])==4
        page.route('**/call',lambda r:r.fulfill(json={'code':'MAINTENANCE','message':'展厅维护中，请稍后重试'}))
        click('导出对照表')
        check('展厅维护中')
        expect(page.locator('.login')).to_be_visible()
        expect(page.locator('nav')).to_be_empty()
        expect(page.locator('#stockAlerts')).to_be_hidden()
        expect(page.locator('dialog')).not_to_be_visible()
        expect(page.locator('body')).not_to_contain_text('APECTA')
        assert not errors,errors
        browser.close()
        print('staff web workflow OK')
finally:
    proc.terminate()
    proc.wait()
