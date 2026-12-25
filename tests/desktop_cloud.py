"""Explicit isolated integration run only. Requires an already authorized test owner in the IDE."""
import sys,threading
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))

from desktop import serve
import cloud_check
from playwright.sync_api import sync_playwright
try:
 with serve(cloud_check) as server:
  threading.Thread(target=server.serve_forever,daemon=True).start()
  with sync_playwright() as pw:
   b=pw.chromium.launch()
   p=b.new_page()
   p.goto('http://'+server.host+'/#'+server.desk.ticket)
   print('loaded',p.locator('h1').inner_text())
   p.reload()
   p.locator('#pair').click()
   p.locator('#pairCode:not(:empty),#toast:not(:empty)').first.wait_for(state='attached',timeout=15000)
   assert len(p.locator('#pairCode').inner_text())==8
   assert 'LOGIN'==p.evaluate("async()=>{try{await gateway.call({action:'session'});return 'unexpected'}catch(e){return e.code}}")
   assert 403==p.request.post('http://'+server.host+'/call',data='{}').status
   import subprocess
   result=subprocess.run(['node','tools/desktop-ide.js'],input=p.locator('#pairCode').inner_text(),text=True,timeout=85)
   print('IDE',result.returncode,flush=True)
   assert result.returncode==0
   try:
    p.locator('#verified').click()
    p.locator('#products article').first.wait_for(timeout=25000)
    print('products',p.locator('#products article').count(),flush=True)
    p.reload()
    p.locator('#products article').first.wait_for(timeout=25000)
    from pathlib import Path
    from backup_test import verify_fixture
    photo=next(f for f in Path('output/device-test').rglob('00123@1.png') if f.stat().st_size==12487)
    verify_fixture('WELOVER',photo.read_bytes())
    p.evaluate("document.body.insertAdjacentHTML('beforeend','<input id=fixture type=file>')")
    p.locator('#fixture').set_input_files(photo)
    assert p.evaluate("""async()=>{const file=document.querySelector('#fixture').files[0];const id=await gateway.upload('WELOVER',file);const links=await gateway.call({action:'images',brand:'WELOVER',files:[id]});return !!links[id]}""")
    p.get_by_text('退出登录',exact=True).click()
    p.locator('#pair').wait_for(timeout=15000)
    assert server.desk.token is None
    p.reload()
    p.locator('#pair').wait_for(timeout=6000)
    assert p.locator('#products article').count()==0
    assert p.evaluate("async()=>{try{await gateway.call({action:'draft',brand:'WELOVER'});return false}catch(e){return e.code==='LOGIN'}}")
    print('logout and refresh OK')
   finally:
    if server.desk.token:server.desk.end_session()
   b.close()
  server.shutdown()
  print("Desktop integration OK")
finally: cloud_check.p.terminate()
