import json
import unittest
import threading
from tools.desktop import Desktop, ROOT, MAX_IMAGE, inspect_original, serve, ENV


class SimulatedCloud:
    def initialize(self):
        return dict(auth_status='READY',current_env_id=ENV)
    def __init__(self):
        self.allowed=True
        self.uploads=0
        self.fail=False

    def call(self, number, tool, **params):
        if tool=='manageStorage':
            self.uploads+=1
            if self.fail:
                raise RuntimeError('interrupted')
            return dict(success=True)
        assert tool=='manageFunctions'
        result=dict(ok=True) if self.allowed else dict(ok=False,code='DENIED')
        return dict(success=True,data=dict(invokeResult=dict(RetMsg=json.dumps(result))))


class DesktopUpload(unittest.TestCase):
    def setUp(self):
        self.cloud=SimulatedCloud()
        self.desk=Desktop(self.cloud)
        self.desk.token='test'
        self.data=next(p for p in (ROOT/'output/device-test').rglob('00123@1.png')
                       if p.stat().st_size==12487).read_bytes()

    def test_only_confirmed_uploads_are_reused_after_authorization(self):
        self.cloud.fail=True
        with self.assertRaises(RuntimeError):
            self.desk.upload('WELOVER',self.data)
        self.cloud.fail=False
        saved=self.desk.upload('WELOVER',self.data)
        self.assertEqual(self.desk.upload('WELOVER',self.data),saved)
        self.assertEqual(self.cloud.uploads,2)
        self.cloud.allowed=False
        self.assertFalse(self.desk.upload('WELOVER',self.data)['ok'])
        self.assertFalse(self.desk.confirmed)
        self.cloud.allowed=True
        self.desk.upload('WELOVER',self.data)
        self.desk.call({'action':'closeDesktop'})
        self.assertFalse(self.desk.confirmed)
        self.assertFalse(self.desk.upload('WELOVER',self.data)['ok'])

    def test_size_corruption_and_wrong_brand(self):
        with self.assertRaises(ValueError):
            inspect_original(bytes(MAX_IMAGE+1))
        with self.assertRaises(OSError):
            inspect_original(b'invalid')
        with self.assertRaises(RuntimeError):
            self.desk.upload('APECTA',self.data)
        self.assertEqual(self.cloud.uploads,0)

    def test_close_refresh_and_disconnect(self):
        self.desk.touch_page('first')
        self.desk.touch_page('first',True)
        self.desk.touch_page('second')
        self.desk.touch_page('first',True)
        self.desk.expire(self.desk.last_seen+20)
        self.assertTrue(self.desk.token)
        self.desk.touch_page('second',True)
        self.desk.expire(self.desk.left_at+16)
        self.assertIsNone(self.desk.token)
        self.desk.token='new'
        self.desk.expire(self.desk.last_seen+151)
        self.assertIsNone(self.desk.token)

    def test_browser_logs_out_and_reloads(self):
        from playwright.sync_api import sync_playwright
        with serve(self.cloud) as server,sync_playwright() as driver:
            server.desk.token='test'
            threading.Thread(target=server.serve_forever,daemon=True).start()
            try:
                browser=driver.chromium.launch()
                page=browser.new_page()
                page.goto('http://'+server.host+'/#'+server.desk.ticket)
                page.evaluate("""()=>{
                    sessionStorage.setItem('paired','yes')
                    document.querySelector('#account').innerHTML='<button data-action="logout">退出登录</button>'
                }""")
                page.get_by_text('退出登录',exact=True).click()
                page.wait_for_selector('body:not([aria-busy])')
                self.assertIsNone(server.desk.token)
                page.reload()
                page.locator('#pair').wait_for(timeout=4000)
                self.assertIsNone(page.evaluate("sessionStorage.getItem('paired')"))
                browser.close()
            finally:
                server.shutdown()

    def test_refresh_same_photo(self):
        from playwright.sync_api import sync_playwright
        with serve(self.cloud) as server, sync_playwright() as driver:
            server.desk.token='test'
            threading.Thread(target=server.serve_forever,daemon=True).start()
            try:
                browser=driver.chromium.launch()
                page=browser.new_page()
                page.goto('http://'+server.host+'/#'+server.desk.ticket)
                def send():
                    page.evaluate("document.body.insertAdjacentHTML('beforeend','<input type=file id=sample>')")
                    page.locator('#sample').set_input_files(dict(name='sample.png',mimeType='image/png',buffer=self.data))
                    return page.evaluate("gateway.upload('WELOVER',document.querySelector('#sample').files[0])")
                first=send()
                page.reload()
                self.assertEqual(first,send())
                self.assertEqual(self.cloud.uploads,1)
                browser.close()
            finally:
                server.shutdown()
