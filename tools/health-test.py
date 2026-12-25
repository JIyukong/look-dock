"""Read-only isolated check. Never print cloud payloads or forward logs."""
import json
import subprocess
import sys
from pathlib import Path
import cloud_check as mcp

root = Path(__file__).resolve().parents[1]


def inspect():
    plan = json.loads((root / 'output/staging/plan.json').read_text('utf8'))
    functions = ['sl2TestShowroom', 'sl2TestOperations']
    if plan['namespace'] != 'sl2test_' or plan['functions'] != functions:
        raise ValueError()
    auth = mcp.initialize()
    if auth['auth_status'] != 'READY' or auth.get('current_env_id') != plan['env']:
        raise ValueError()
    counter = iter(range(3, 20))

    def read(tool, **args):
        result = mcp.call(next(counter), tool, envId=plan['env'], **args)
        if not result.get('success'):
            raise ValueError()
        return result['data']

    data = {}
    for name in functions:
        detail = read('queryFunctions', action='getFunctionDetail', functionName=name)
        logs = read('queryFunctions', action='listFunctionLogs', functionName=name, limit=100)
        # Each invocation emits several rows. Pass only a local grouping index and status.
        groups = {}
        rows = []
        for row in logs['logs']:
            if not row.get('requestId'):
                raise ValueError()
            index = groups.setdefault(row['requestId'], len(groups))
            start = str(row.get('log', '')).upper().startswith(('START ', 'EVENT ', 'INIT REPORT '))
            rows.append([index, start, row.get('statusCode'), row.get('retCode')])
        data[name] = dict(state=detail['functionDetail']['Status'],
                          rows=rows)
    for key in ['catalog', 'stock']:
        rows = read('readNoSqlDatabaseContent', collectionName='sl2test_' + key, limit=2,
                    query={'_id': {'$in': ['WELOVER', 'APECTA']}})
        data[key] = {r['_id']: r['value'] for r in rows}
    return subprocess.run(['node', 'tools/health.js'], cwd=root,
                          input=json.dumps(data), encoding='utf8', timeout=15).returncode


try:
    sys.exit(inspect())
except Exception:
    print('巡检未完成，请检查隔离环境、登录与连接。')
    sys.exit(2)
finally:
    mcp.p.terminate()
