"""Build an offline owner workstation without accessing any cloud credentials."""
from pathlib import Path
import hashlib,json,re,subprocess,sys,tempfile
if __package__:
    from .pc_owner import config
else:
    from pc_owner import config

ROOT=Path(__file__).resolve().parents[1]

def build(candidate):
    if not re.fullmatch('rc-[A-Za-z0-9_-]{6}',candidate):
        raise ValueError('candidate')
    subprocess.run(['node','tools/candidate.js','--verify',candidate],cwd=ROOT,check=True,stdout=subprocess.DEVNULL)
    source=ROOT/'output/candidates'/candidate
    info=json.loads((source/'manifest.json').read_text('utf8'))
    files={f:(ROOT/'tools'/f).read_bytes() for f in ('pc_runtime.py','pc_owner.py','cloud_check.py')}
    for name in ('app.js','index.html','import.js','weekly.js','style.css'):
        files['web/'+name]=(source/'web'/name).read_bytes()
    files['web/transport.js']=(ROOT/'tools/desktop.js').read_bytes()
    launcher=(ROOT/'打开电脑后台（隔离测试）.cmd').read_text('utf8')
    files['打开店主后台.cmd']=launcher.replace('-X utf8 tools\\desktop.py','-B -X utf8 pc_owner.py').replace('\n','\r\n').encode()
    if b'-B -X utf8 pc_owner.py' not in files['打开店主后台.cmd']:
        raise ValueError('launcher')
    for data in files.values():
        if any(marker in data for marker in (b'sl2test_',b'sl2TestOperations',b'BEGIN PRIVATE KEY',b'127.0.0.1:4186')):
            raise ValueError('test path or secret')
    base=ROOT/'output/owner'
    base.mkdir(exist_ok=True)
    target=Path(tempfile.mkdtemp(prefix=candidate+'-',dir=base))
    for name,data in files.items():
        (target/name).parent.mkdir(exist_ok=True)
        (target/name).write_bytes(data)
    manifest=dict(candidate=candidate,env=info['env'],bucket=info['bucket'],
                  sha256={name:hashlib.sha256(data).hexdigest() for name,data in files.items()})
    (target/'release.json').write_text(json.dumps(manifest,indent=2),'utf8')
    config(target)
    return target

if __name__=='__main__':
    print(build(sys.argv[1]))
