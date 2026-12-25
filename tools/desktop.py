"""Only isolated resources and approved fixture images."""
import json
from pathlib import Path
if __package__:
    from .pc_runtime import BaseDesktop, create_server, inspect_original, MAX_IMAGE, launch
else:
    from pc_runtime import BaseDesktop, create_server, inspect_original, MAX_IMAGE, launch

ROOT=Path(__file__).resolve().parents[1]
STAGE=ROOT/'output/staging'
PLAN=json.loads((STAGE/'plan.json').read_text('utf8'))
ENV=PLAN['env']

class Desktop(BaseDesktop):
    env=ENV
    staff='sl2test_staff'
    function='sl2TestOperations'
    folder='sl2test/'
    media=PLAN['variables']['STALL_MEDIA_PREFIX']
    web=STAGE/'web'
    transport=ROOT/'tools/desktop.js'
    label='隔离测试'
    failure='操作未完成。隔离测试只允许指定模拟图，请检查连接及资料。'

    def validate_upload(self,brand,data):
        if __package__:
            from .backup_test import verify_fixture
        else:
            from backup_test import verify_fixture
        verify_fixture(brand,data)

def serve(client):
    auth=client.initialize()
    if (auth.get('auth_status')!='READY' or auth.get('current_env_id')!=ENV or PLAN['namespace']!='sl2test_' or
        PLAN['variables']['STALL_MEDIA_PREFIX']!='cloud://'+ENV+'.'+PLAN['bucket']+'/sl2test/'):
        raise RuntimeError('environment')
    return create_server(Desktop(client))

if __name__=='__main__':
    import cloud_check
    launch(serve,cloud_check)
