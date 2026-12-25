import json,unittest,tempfile,hashlib
from pathlib import Path
from tools.pc_owner import Owner,config

class LocalCloud:
    def __init__(self):
        self.switch={}
        self.files={}
        self.writes=0
        self.authorized=False
    def call(self,number,tool,**kw):
        assert kw['envId']=='local'
        if tool=='manageFunctions':
            assert kw['functionName']=='stallOperations' and kw['params']['desktopToken']
            return dict(success=True,data=dict(invokeResult=dict(RetMsg=json.dumps(dict(ok=True)))))
        if tool=='manageStorage':
            assert kw['cloudPath'].startswith(('sl2/WELOVER/','sl2/APECTA/'))
            self.files[kw['cloudPath']]=hashlib.sha256(Path(kw['localPath']).read_bytes()).hexdigest()
            return dict(success=True)
        assert kw['collectionName']=='sl2_staff'
        if tool=='writeNoSqlDatabaseContent':
            assert kw['query']=={'_id':'desktopPending'}
            self.pending={k.split('.')[1]:v for k,v in kw['update']['$set'].items()}
            self.writes+=1
            return dict(success=True)
        if kw['query']['_id']=='desktop':
            assert kw['query']['value.digest']==self.pending['digest']
            assert kw['query']['value.release']==self.pending['release']
            return dict(success=True,total=int(self.authorized),data=[{'_id':'desktop'}] if self.authorized else [])
        value=self.switch if kw['query']['_id']=='maintenance' else self.pending
        return dict(success=True,total=1,data=[dict(value=value)])

class OwnerTest(unittest.TestCase):
    def test_switch(self):
        c=LocalCloud()
        d=Owner(c,dict(candidate='test',env='local',bucket='bucket'),Path('.'))
        for c.switch in ({},{'paused':True,'desktopRelease':'test'},{'paused':False,'desktopRelease':'other'}):
            self.assertFalse(d.pair()['ok'])
        self.assertEqual(c.writes,0)
        c.switch=dict(paused=False,desktopRelease='test',showroomPaused=True)
        self.assertTrue(d.pair()['ok'])
        self.assertEqual(c.writes,1)
        for action in ['session','draft','customers','publish']:
            self.assertEqual(d.call({'action':action})['code'],'LOGIN')
        c.authorized=True
        self.assertTrue(d.call({'action':'session'})['ok'])
        c.switch['paused']=True
        self.assertFalse(d.call({'action':'session'})['ok'])
        self.assertIsNone(d.token)

    def test_package_changes(self):
        with tempfile.TemporaryDirectory() as tmp:
            base=Path(tmp)
            (base/'release.json').write_text(json.dumps(dict(sha256={'a':hashlib.sha256(b'ok').hexdigest()})))
            (base/'a').write_bytes(b'ok')
            config(base)
            (base/'extra').touch()
            with self.assertRaises(ValueError):config(base)
            (base/'extra').unlink()
            (base/'a').write_bytes(b'changed')
            with self.assertRaises(ValueError):config(base)
