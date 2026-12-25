"""Read-only cloud preflight. Only initial-hold reads the maintenance record."""
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INDEXES = json.loads((ROOT / "tools/list-indexes.json").read_text("utf8"))
TABLES = "customers invites catalog stock selections visits history reports staff audit drafts revisions".split()


def examine(read, env, bucket, isolated):
    prefix = "sl2test_" if isolated else "sl2_"
    tables = [prefix + name for name in TABLES]
    functions = ["sl2TestShowroom", "sl2TestOperations"] if isolated else ["stallShowroom", "stallOperations"]
    info = read("queryEnv", action="info")["EnvInfo"]
    issues = []
    if info["EnvId"] != env or info["Status"] != "NORMAL" or not info["RuntimeBackends"]["nosql"]:
        raise ValueError("environment")
    if bucket not in [x["Bucket"] for x in info["Storages"]]:
        raise ValueError("bucket")
    storage = read("queryPermissions", action="getResourcePermission", resourceType="storage", resourceId=bucket)
    if storage["data"]["aclTag"] != "PRIVATE":
        issues.append("存储桶权限需复核")
    rules = read("queryPermissions", action="listResourcePermissions", resourceType="function", resourceIds=functions)
    expected = {"*":{"invoke":"auth != null && auth.loginType != 'ANONYMOUS'"}}
    policies = rules["data"]["permissions"]
    if len(policies)!=1 or policies[0]["Permission"]!="CUSTOM" or json.loads(policies[0]["SecurityRule"])!=expected:
        issues.append("云函数调用规则与已验证配置不同，请复核")
    resp = read("readNoSqlDatabaseStructure", action="listCollections", limit=100)
    found = {r["TableName"] for r in resp["collections"]}
    if len(found) != resp["pager"]["Total"]:
        raise ValueError("incomplete collections")
    existing = [t for t in tables if t in found]
    if len(existing)!=len(tables):
        issues.append("缺少业务集合 "+str(len(tables)-len(existing))+" 个")
    if existing:
        rules = read("queryPermissions", action="listResourcePermissions", resourceType="noSqlDatabase", resourceIds=existing)
        safe = {p["Resource"] for p in rules["data"]["permissions"] if p["Permission"]=="ADMINONLY"}
        for name in existing:
            if name not in safe:
                issues.append(name+" 未确认仅管理端可访问")
    indexes = 0
    for table, keys in INDEXES.items():
        name = prefix + table
        if name not in existing:
            continue
        result = read("readNoSqlDatabaseStructure", action="listIndexes", collectionName=name)
        if any([[k["Name"],str(k["Direction"])] for k in i["Keys"]]==keys and not i["Unique"]
               and not i["Sparse"] and not i.get("PartialFilterExpression") for i in result["indexes"]):
            indexes += 1
        else:
            issues.append(name+" 缺少列表索引")
    listing = read("queryFunctions", action="listFunctions", limit=100)["data"]
    if len(listing["functions"]) != listing["totalCount"]:
        raise ValueError("incomplete functions")
    names = {f["FunctionName"]:f for f in listing["functions"]}
    for name in functions:
        if name not in names:
            issues.append("缺少函数 "+name)
        elif names[name]["Namespace"]!=env or names[name]["Status"]!="Active" or names[name]["Runtime"]!="Nodejs20.19":
            issues.append(name+" 运行环境、版本或状态不符合候选配置")
    usage = read("queryEnv", action="usage")["Credits"]
    if usage["total"]<=0 or usage["used"]>=usage["total"]:
        issues.append("资源点余量需复核")
    return dict(scope="隔离" if isolated else "正式",collections=len(existing),indexes=indexes,
                functions=sum(f in names for f in functions),creditsUsed=usage["used"],creditsTotal=usage["total"],
                expires=info.get("BillingInfo",{}).get("ExpireTime"),issues=issues)


def initial_hold(read, release):
    """Confirm the unopened state, without reading business records or printing configuration."""
    issues=[]
    rows=read("readNoSqlDatabaseStructure",action="listCollections",limit=100)
    counts={r["TableName"]:r["Count"] for r in rows["collections"] if r["TableName"].startswith("sl2_")}
    if len(rows["collections"])!=rows["pager"]["Total"] or counts!={"sl2_"+t:int(t=="staff") for t in TABLES}:
        issues.append("正式集合数量或记录数不符合首次开通前状态")
    result=read("readNoSqlDatabaseContent",collectionName="sl2_staff",query={"_id":"maintenance"},
                projection={"_id":1,"value.paused":1,"value.showroomPaused":1},limit=1)
    if result["total"]!=1 or len(result["data"])!=1 or result["data"][0]["_id"]!="maintenance" or not all(
            result["data"][0]["value"].get(k) is True for k in ("paused","showroomPaused")):
        issues.append("未确认后台和展厅均关闭")
    for name in ("stallOperations","stallShowroom"):
        data=read("queryFunctions",action="getFunctionDetail",functionName=name,revealEnvValues=True)["data"]
        d=data["functionDetail"]
        settings={v["Key"]:v["Value"] for v in d["Environment"]["Variables"] if v["Key"].startswith("STALL_")}
        if (d["Namespace"]!=release["env"] or d["Status"]!="Active" or d["Runtime"]!="Nodejs20.19"
                or d["Timeout"]!=15 or d["MemorySize"]!=256 or data.get("triggers")!=[] or settings!=release["variables"]):
            issues.append(name+" 配置或触发器不符合首次开通前状态")
    return issues


def owner_hold(read,candidate):
    result=read("readNoSqlDatabaseContent",collectionName="sl2_staff",
                query={"_id":{"$in":["maintenance","admin"]}},limit=2,
                projection={"_id":1,"value.paused":1,"value.showroomPaused":1,"value.desktopRelease":1,
                            "value.active":1,"value.uid":1,"value.expires":1})
    rows={r["_id"]:r["value"] for r in result["data"]}
    control=rows.get("maintenance",{})
    admin=rows.get("admin",{})
    issues=[]
    if (control.get("paused") is not False or control.get("showroomPaused") is not True or
            control.get("desktopRelease")!=candidate):
        issues.append("当前开关不符合仅开放指定版本后台、暂停客户展厅的要求")
    if admin.get("active") is not True or not re.fullmatch("mp_[a-f0-9]{28}",admin.get("uid","")) or "expires" in admin:
        issues.append("未确认正式微信管理员绑定")
    return issues


def run(candidate, mode):
    if not re.fullmatch("rc-[A-Za-z0-9_-]{6}",candidate) or mode not in ("isolated","production","initial-hold","owner-only"):
        raise ValueError("arguments")
    subprocess.run(["node","tools/candidate.js","--verify",candidate],cwd=ROOT,check=True,
                   stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=30)
    release=json.loads((ROOT/"output/candidates"/candidate/"manifest.json").read_text("utf8"))
    import cloud_check as client
    try:
        auth=client.initialize()
        if auth["auth_status"]!="READY" or auth["current_env_id"]!=release["env"]:
            raise ValueError("binding")
        counter=iter(range(3,50))
        def read(tool,**args):
            hold_read=(mode=="initial-hold" and tool=="readNoSqlDatabaseContent" and
                       args.get("collectionName")=="sl2_staff" and args.get("query")=={"_id":"maintenance"})
            hold_read=hold_read or (mode=="owner-only" and tool=="readNoSqlDatabaseContent" and
                       args.get("collectionName")=="sl2_staff" and args.get("query")=={"_id":{"$in":["maintenance","admin"]}})
            if not hold_read and tool not in ("queryEnv","queryPermissions","readNoSqlDatabaseStructure","queryFunctions"):
                raise ValueError("tool")
            r=client.call(next(counter),tool,envId=release["env"],**args)
            if r.get("success") is False:
                raise ValueError("unavailable")
            return r
        summary=examine(read,release["env"],release["bucket"],mode=="isolated")
        if mode=="initial-hold" and not summary["issues"]:
            summary["scope"]="正式·首次开放前双维护"
            summary["issues"].extend(initial_hold(read,release))
        if mode=="owner-only" and not summary["issues"]:
            summary["scope"]="正式·店主管理开放、客户展厅暂停"
            summary["issues"].extend(owner_hold(read,candidate))
        print(json.dumps(summary,ensure_ascii=False))
        return int(bool(summary["issues"]))
    finally:
        client.p.terminate()


if __name__=="__main__":
    try:
        sys.exit(run(*sys.argv[1:]))
    except Exception as exc:
        print("只读核对未完成，请检查候选、登录和云端查询结果。",type(exc).__name__)
        sys.exit(2)
