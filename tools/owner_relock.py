"""Close only the specifically authorized temporary owner window. Never open it."""
import time,re,sys

def close(client,env,tag):
    if not re.fullmatch(r'owner-review-\d{13}',tag):
        raise ValueError('window')
    auth=client.initialize()
    if auth.get('auth_status')!='READY' or auth.get('current_env_id')!=env:
        raise ValueError('environment')
    args=dict(collectionName='sl2_staff',envId=env)
    def control(i):
        return client.call(i,'readNoSqlDatabaseContent',**args,query={'_id':'maintenance'},limit=1)['data'][0]['value']
    current=control(5)
    if current.get('tag')!=tag or current.get('showroomPaused') is not True:
        return False
    now=int(time.time()*1000)
    client.call(6,'writeNoSqlDatabaseContent',**args,action='update',isMulti=False,upsert=False,
                query={'_id':'maintenance','value.tag':tag,'value.showroomPaused':True},
                update={'$set':{'value.paused':True,'value.reason':'验收结束维护','value.at':now},
                        '$unset':{'value.desktopRelease':1}})
    held=control(7)
    if held.get('tag')!=tag or held.get('paused') is not True or held.get('showroomPaused') is not True:
        raise RuntimeError('hold')
    for i,key in enumerate(('desktopPending','desktop'),8):
        client.call(i,'writeNoSqlDatabaseContent',**args,action='update',isMulti=False,upsert=False,
                    query={'_id':key},update={'$set':{'value.expires':0},
                        '$unset':{'value.digest':1,'value.release':1,'value.code':1,'value.uid':1,'value.bindingExpiry':1}})
    return True

if __name__=='__main__':
    from pathlib import Path
    import json
    tag=sys.argv[1]
    until=int(tag.split('-')[-1])/1000
    if not 0<=until-time.time()<=1800:
        raise ValueError('deadline')
    env=json.loads((Path(__file__).resolve().parents[1]/'output/candidates/rc-01infC/manifest.json').read_text('utf8'))['env']
    time.sleep(max(0,until-time.time()))
    import cloud_check
    try:
        print('closed' if close(cloud_check,env,tag) else 'window no longer active')
    finally:
        cloud_check.p.terminate()
