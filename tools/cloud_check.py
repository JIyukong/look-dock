"""只读核对本机 CloudBase MCP 身份和候选环境。无登录、绑定或写入。"""
import os, json, subprocess, sys
from pathlib import Path

sys.stdout.reconfigure(encoding='utf8')
cli = Path(os.environ['LOCALAPPDATA'])/'StallLookTools/node_modules/@cloudbase/cloudbase-mcp/dist/cli.cjs'
p = subprocess.Popen(['node',str(cli)], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                     stderr=subprocess.DEVNULL, encoding='utf8')

def send(i,method,params):
    data = dict(jsonrpc='2.0',method=method,params=params)
    if i:
        data['id'] = i
    print(json.dumps(data),file=p.stdin,flush=True)
    while i:
        line = p.stdout.readline()
        if not line:
            raise RuntimeError("MCP closed")
        r=json.loads(line)
        if r.get('id')==i:
            return r.get('result',r)

def call(i,name,**kw):
    result=send(i,'tools/call',dict(name=name,arguments=kw))
    if result.get('isError'):
        raise RuntimeError(name+' unavailable')
    return json.loads(result['content'][0]['text'])

def initialize():
    send(1,'initialize',dict(protocolVersion='2025-03-26',capabilities={},clientInfo=dict(name='local-check',version='1')))
    send(None,'notifications/initialized',{})
    auth=call(2,'auth',action='status')
    print(auth['auth_status'],auth.get('current_region'))
    return auth

def main():
    auth=initialize()
    if auth['auth_status']=='READY':
        result=call(3,'queryEnv',action='list')
        def summarize(o):
            if isinstance(o,list):
                for item in o:
                    summarize(item)
            if isinstance(o,dict):
                if 'EnvId' in o or 'envId' in o:
                    print({k:v for k,v in o.items() if k in ('EnvId','envId','Alias','Status','EnvType','Region','PackageName','PackageId','Source','IsAutoRenew')})
                else:
                    for value in o.values():
                        summarize(value)
        print(list(result) if isinstance(result,dict) else len(result))
        summarize(result)
if __name__=='__main__':
    try:
        main()
    finally:
        p.terminate()
