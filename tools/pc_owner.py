"""Owner workstation entry point, distributed only in a verified local package."""
import json, hashlib
from pathlib import Path
if __package__:
    from .pc_runtime import BaseDesktop, create_server, launch
else:
    from pc_runtime import BaseDesktop, create_server, launch

BASE=Path(__file__).resolve().parent

def config(directory):
    manifest=json.loads((directory/'release.json').read_text('utf8'))
    files={p.relative_to(directory).as_posix() for p in directory.rglob('*') if p.is_file()}
    if files!=set(manifest['sha256'])|{'release.json'}:
        raise ValueError('unexpected files')
    for filename,digest in manifest['sha256'].items():
        file=directory/filename
        if file.is_symlink() or hashlib.sha256(file.read_bytes()).hexdigest()!=digest:
            raise ValueError('package changed')
    return manifest

class Owner(BaseDesktop):
    staff='sl2_staff'
    function='stallOperations'
    folder='sl2/'
    label='正式管理'
    failure='操作未完成，请核对维护状态、图片及网络连接。'

    def __init__(self,client,manifest,directory):
        super().__init__(client)
        self.env=manifest['env']
        self.release=manifest['candidate']
        self.media='cloud://'+self.env+'.'+manifest['bucket']+'/'+self.folder
        self.web=directory/'web'
        self.transport=self.web/'transport.js'

    def enabled(self):
        r=self.cloud('readNoSqlDatabaseContent',collectionName=self.staff,
                     query={'_id':'maintenance'},limit=1)
        flags=r['data'][0]['value'] if r.get('total')==1 else {}
        return flags.get('paused') is False and flags.get('desktopRelease')==self.release

    def pair(self):
        if not self.enabled():
            return dict(ok=False,message='店主电脑入口尚未开放')
        return super().pair()

    def call(self,event):
        if event.get('action')!='closeDesktop' and not self.enabled():
            self.token=None
            self.confirmed.clear()
            return dict(ok=False,code='MAINTENANCE',message='电脑工作台已暂停')
        if self.token:
            digest=hashlib.sha256(self.token.encode()).hexdigest()
            import time
            result=self.cloud('readNoSqlDatabaseContent',collectionName=self.staff,limit=1,
                              query={'_id':'desktop','value.digest':digest,'value.release':self.release,
                                     'value.expires':{'$gt':int(time.time()*1000)}},projection={'_id':1})
            if result.get('total')!=1 or result.get('data')!=[{'_id':'desktop'}]:
                self.confirmed.clear()
                return dict(ok=False,code='LOGIN',message='请在微信中确认本次电脑登录')
        return super().call({**event,'desktopRelease':self.release})

    def validate_upload(self,brand,data):
        if not self.token:
            raise ValueError('not paired')

def serve(client):
    manifest=config(BASE)
    auth=client.initialize()
    if auth.get('auth_status')!='READY' or auth.get('current_env_id')!=manifest['env']:
        raise RuntimeError('请核对云开发登录及环境')
    return create_server(Owner(client,manifest,BASE))

if __name__=='__main__':
    import cloud_check
    launch(serve,cloud_check)
