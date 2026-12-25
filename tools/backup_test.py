"""Read only the 12 isolated CloudBase collections and synthetic test PNGs."""
from pathlib import Path
import re,json,hashlib,datetime,itertools,tempfile

root=Path(__file__).resolve().parents[1]
tables='customers invites catalog stock selections visits history reports staff audit drafts revisions'.split()
counter=itertools.count(5)
fixtures={
    'APECTA':{6568:'49f59303b60728ce3f0c5f5770f3f3564d4d4e9cd804a8a98437086499dda59f'},
    'WELOVER':{
        7276:'1a5cc583d0b93b3a14484c37155e0a8a5eff4a1a02d8fc18cc208f3bc1c51273',
        12487:'a95a701dae3288aa61a9b2aefc4f1ca15274c873b10d1196d16f45bba48a945d',
        12823:'49ea508882ceb3e01d20de1e81737169408c9f0b1b311f3226b1982ae0d75474',
        11899:'a9d084edbddf09e377038889bc8fabf7441e41a32eb2c88d2fbeb3c6afdca217'
    }
}
def check(ok,note):
    if not ok:
        raise RuntimeError(note)
def read(tool,**params):
    data=mcp.call(next(counter),tool,envId=env,**params)
    check(data.get('success'),tool+' failed')
    return data
def records(table,fetch=read,limit=100):
    check(table in tables,'unexpected collection')
    name='sl2test_'+table
    rows=[]
    total=None
    while total is None or len(rows)<total:
        res=fetch('readNoSqlDatabaseContent',collectionName=name,limit=limit,offset=len(rows),sort=[dict(key='_id',direction=1)])
        if total is None:
            total=res['total']
        check(total==res['total'] and len(res['data'])==min(limit,total-len(rows)),'incomplete or changing collection')
        for row in res['data']:
            check(row['_id'] and (not rows or rows[-1]['_id']<row['_id']),'duplicate or unordered id')
            rows.append({'_id':row['_id'],'value':row['value']})
    return rows

def verify_fixture(brand,content):
    check(hashlib.sha256(content).hexdigest()==fixtures[brand].get(len(content)),'unexpected PNG content')

def check_refs(data,prefix,files):
    if isinstance(data,dict):
        for value in data.values():
            check_refs(value,prefix,files)
    elif isinstance(data,list):
        for value in data:
            check_refs(value,prefix,files)
    elif isinstance(data,str) and data.startswith('cloud://'):
        check(data.startswith(prefix) and 'sl2test/'+data[len(prefix):] in files,'missing or foreign media')

def capture():
    check(plan['namespace']=='sl2test_' and plan['collections']==['sl2test_'+n for n in tables],'not the test plan')
    auth=mcp.initialize()
    check(auth['auth_status']=='READY' and auth.get('current_env_id')==env,'wrong environment or not logged in')
    prefix=plan['variables']['STALL_MEDIA_PREFIX']
    check(prefix=='cloud://'+env+'.'+plan['bucket']+'/sl2test/','wrong media prefix')
    stamp=datetime.datetime.now().strftime('%Y%m%d-%H%M%S')
    directory=root/'output/restore-drill'
    directory.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=directory) as temp:
        target=Path(temp)/stamp
        target.mkdir()
        export(target,prefix)
        target.rename(directory/stamp)
    print('Backup ready',stamp)

def export(target,prefix):
    db={name:records(name) for name in tables}
    def omit_sessions(data):
        data['staff']=[r for r in data['staff'] if r['_id'] not in ('desktop','desktopPending')]
    omit_sessions(db)
    check(all(r['value']['test'] and not r['value']['active'] for r in db['customers']),'unexpected customer')
    check(all(not r['value']['active'] and not r['value'].get('trial') for r in db['staff'] if r['_id']!='maintenance'),'admin or device trial still configured')
    # Trial state is intentionally separate from recoverable brand drafts.
    db['drafts']=[r for r in db['drafts'] if r['_id'] not in ('trial-WELOVER','trial-APECTA')]
    (target/'db.json').write_text(json.dumps(db,ensure_ascii=False,sort_keys=True),encoding='utf8')
    files=['db.json']
    for brand in ['WELOVER','APECTA']:
        directory='sl2test/'+brand+'/'
        res=read('queryStorage',action='list',cloudPath=directory)['data']
        check(res['totalCount']==len(res['files']),'incomplete media list')
        for f in res['files']:
            key=f['Key']
            check(re.fullmatch(directory+r'(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.png',key)
                  and int(f['Size']) in fixtures[brand] and key not in files,'unexpected object')
            local=target/key
            local.parent.mkdir(parents=True,exist_ok=True)
            read('manageStorage',action='download',cloudPath=key,localPath=str(local))
            verify_fixture(brand,local.read_bytes())
            files.append(key)
    check_refs(db,prefix,set(files))
    end={name:records(name) for name in tables}
    omit_sessions(end)
    end['drafts']=[r for r in end['drafts'] if r['_id'] not in ('trial-WELOVER','trial-APECTA')]
    check(db==end,'test data changed during capture')
    manifest={'prefix':plan['variables']['STALL_MEDIA_PREFIX'],
              'sha256':{key:hashlib.sha256((target/key).read_bytes()).hexdigest() for key in files}}
    (target/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf8')
    print(len(tables),'collections',sum(map(len,db.values())),'records',len(files)-1,'PNG')
if __name__=='__main__':
    plan=json.loads((root/'output/staging/plan.json').read_text('utf8'))
    env=plan['env']
    import cloud_check as mcp
    try:
        capture()
    finally:
        mcp.p.terminate()
