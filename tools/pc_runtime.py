import hashlib, io, itertools, json, secrets, time, tempfile, webbrowser
from PIL import Image
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock

MAX_IMAGE=16*1024*1024

def inspect_original(data):
    if not 0<len(data)<=MAX_IMAGE:
        raise ValueError('image size')
    with Image.open(io.BytesIO(data),formats=['JPEG','PNG','WEBP']) as image:
        # Camera MPO stores auxiliary frames in a JPEG. Verify its primary frame without rewriting the file.
        if image.width*image.height>40000000 or (image.format!='MPO' and getattr(image,'is_animated',False)):
            raise ValueError('image dimensions')
        extension={'JPEG':'jpg','MPO':'jpg','PNG':'png','WEBP':'webp'}[image.format]
        image.verify()
    with Image.open(io.BytesIO(data)) as image:
        image.load()
    return extension,hashlib.sha256(data).hexdigest()

class BaseDesktop:
    def __init__(self, client):
        self.client=client
        self.counter=itertools.count(5)
        self.token=None
        self.ticket=secrets.token_hex(32)
        self.lock=Lock()
        self.last_request=time.monotonic()
        self.confirmed={}
        self.page=None
        self.left_at=None
        self.last_seen=time.monotonic()

    def touch_page(self,page,leaving=False):
        if leaving:
            if page==self.page:
                self.left_at=time.monotonic()
        else:
            self.page=page
            self.last_seen=time.monotonic()
            self.left_at=None

    def end_session(self):
        try:
            if self.token:
                return self.call({'action':'closeDesktop'})
            return dict(ok=True,data={'closed':True})
        finally:
            self.token=None
            self.confirmed.clear()

    def expire(self,now):
        if self.token and (now-self.last_seen>150 or now-self.last_request>=3600 or
                           (self.left_at is not None and now-self.left_at>=15)):
            try:
                self.end_session()
            except Exception:
                print('本机授权已清空。云端退出未确认，请在微信中退出电脑登录。')

    def cloud(self,tool,**args):
        result=self.client.call(next(self.counter),tool,envId=self.env,**args)
        if not result.get('success'):
            raise RuntimeError('CloudBase')
        return result

    def pair(self):
        token=secrets.token_hex(32)
        code=str(secrets.randbelow(100000000)).zfill(8)
        fields={'code':code,'expires':int(time.time()*1000)+180000,
                'digest':hashlib.sha256(token.encode()).hexdigest()}
        if getattr(self,'release',None):
            fields['release']=self.release
        where={'collectionName':self.staff,'query':{'_id':'desktopPending'}}
        self.cloud('writeNoSqlDatabaseContent',action='update',upsert=True,isMulti=False,
                   update={'$set':{'value.'+k:v for k,v in fields.items()}},**where)
        row=self.cloud('readNoSqlDatabaseContent',limit=1,**where)['data'][0]['value']
        if not all(row.get(k)==v for k,v in fields.items()):
            raise RuntimeError('pair')
        self.token=token
        self.confirmed.clear()
        return dict(ok=True,data=dict(code=code))

    def call(self,event):
        if not self.token:
            return dict(ok=False,code='LOGIN',message='请先配对')
        if event.get('action') in ('approveDesktop','identity','adminAccess'):
            raise ValueError('unsupported')
        response=self.cloud('manageFunctions',action='invokeFunction',functionName=self.function,
                            params={**event,'desktopToken':self.token})['data']['invokeResult']
        result=json.loads(response['RetMsg'])
        if result.get('code') in ('LOGIN','DENIED','MAINTENANCE') or event.get('action')=='closeDesktop':
            self.confirmed.clear()
        if event.get('action')=='closeDesktop' and result.get('ok'):
            self.token=None
        return result

    def upload(self,brand,data):
        if brand not in ('WELOVER','APECTA'):
            raise ValueError('brand')
        self.validate_upload(brand,data)
        extension,digest=inspect_original(data)
        session=self.call({'action':'session'})
        if not session.get('ok'):
            return session
        if (brand,digest) in self.confirmed:
            return dict(ok=True,data=self.confirmed[brand,digest])
        key=brand+'/'+secrets.token_hex(16)+'.'+extension
        with tempfile.TemporaryDirectory() as folder:
            image=Path(folder)/('sample.'+extension)
            image.write_bytes(data)
            self.cloud('manageStorage',action='upload',cloudPath=self.folder+key,localPath=str(image))
        file_id=self.media+key
        self.confirmed[brand,digest]=file_id
        return dict(ok=True,data=file_id)

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def reply(self,body,mime):
        self.send_response(200)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Frame-Options','DENY')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Content-Security-Policy',"default-src 'self'; img-src 'self' https:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.headers.get('Host')!=self.server.host or self.path not in ('/','/style.css','/transport.js','/app.js','/weekly.js','/import.js'):
            return self.send_error(404)
        name=self.path[1:] or 'index.html'
        desk=self.server.desk
        file=desk.transport if name=='transport.js' else desk.web/name
        body=file.read_bytes()
        if name=='index.html':
            body=body.replace(b'<small>', ('<small>'+desk.label+' · ').encode(),1)
        self.reply(body,{'.js':'text/javascript','.css':'text/css','.html':'text/html; charset=utf-8'}[file.suffix])

    def do_POST(self):
        desk=self.server.desk
        if (self.headers.get('Host')!=self.server.host or self.headers.get('Origin')!='http://'+self.server.host or
            not secrets.compare_digest(self.headers.get('X-Stall-Desktop',''),desk.ticket)):
            return self.send_error(403)
        try:
            length=int(self.headers['Content-Length'])
            if not 0<=length<=(MAX_IMAGE if self.path.startswith('/upload/') else 1500000):
                raise ValueError('size')
            self.connection.settimeout(10)
            raw=self.rfile.read(length)
            if len(raw)!=length:
                raise ValueError('incomplete')
            with desk.lock:
                desk.expire(time.monotonic())
                desk.touch_page(self.headers.get('X-Stall-Page'),self.path=='/leave')
                if self.path not in ('/alive','/leave'):
                    desk.last_request=time.monotonic()
                if self.path in ('/alive','/leave'):result=dict(ok=True,data=bool(desk.token))
                elif self.path=='/pair': result=desk.pair()
                elif self.path=='/call':
                    event=json.loads(raw)
                    result=desk.end_session() if event.get('action')=='closeDesktop' else desk.call(event)
                elif self.path in ('/upload/WELOVER','/upload/APECTA'): result=desk.upload(self.path.split('/')[-1],raw)
                else: return self.send_error(404)
        except Exception:
            result=dict(ok=False,message=desk.failure)
        self.reply(json.dumps(result).encode(),'application/json')

def create_server(desk):
    server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
    server.host='127.0.0.1:'+str(server.server_port)
    server.desk=desk
    return server

def launch(serve,cloud_check):
    try:
        with serve(cloud_check) as server:
            if not webbrowser.open('http://'+server.host+'/#'+server.desk.ticket):
                raise RuntimeError('browser')
            print('已打开'+server.desk.label+'工作台。请保持此窗口打开。退出登录后可以关闭本窗口。')
            server.timeout=2
            while True:
                server.handle_request()
                with server.desk.lock:
                    now=time.monotonic()
                    server.desk.expire(now)
                    if now-server.desk.last_request>=3600:
                        break
            print('一小时无操作，本机工作台已关闭。')
    finally:
        cloud_check.p.terminate()
