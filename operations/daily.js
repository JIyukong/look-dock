'use strict'
const {spawnSync}=require('node:child_process')
const fs=require('node:fs')
const path=require('node:path')
const {brands}=require('../cloudfunctions/stallShowroom/domain')
const root=path.resolve(__dirname,'..')

class SyncError extends Error {
  constructor(message,code='SOURCE'){super(message);this.code=code}
}

function convert(dir,mappings){
  const args=dir==='rds-verified'?['erp.verified']:dir==='rds'?['erp.rds','--preview']:['erp.daily',path.resolve(dir)]
  const output=spawnSync(process.env.STALL_PYTHON||'python',['-X','utf8','-m',...args],{
    cwd:root,input:JSON.stringify(mappings),encoding:'utf8',timeout:120000,maxBuffer:8*1024*1024,
    windowsHide:true,env:Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('STALL_')))
  })
  if(output.error)throw new SyncError('请检查 Python 环境或读取超时')
  let result
  try{result=JSON.parse(output.stdout)}catch{throw new SyncError(dir==='rds'?'数据库读取失败，请检查本机连接配置':'读取失败，请检查 Excel 和 openpyxl')}
  if(result.error||output.status!==0)throw new SyncError(result.error||'数据校验失败',result.code)
  return result
}

async function retry(call,event){
  for(let i=0;i<3;i++){
    try{return await call(event)}
    catch(e){
      if(e instanceof SyncError||i===2)throw e
      await new Promise(done=>setTimeout(done,500*(i+1)))
    }
  }
}

async function sync(call,dir,{apply=false,preflight=apply,clock=Date.now}={}){
  if(dir==='rds'&&apply)throw new SyncError('数据库尚在核对阶段，仅允许试算')
  const started=clock()
  const mappings=[]
  for(const brand of brands)mappings.push(await retry(call,{action:'mapping',brand}))
  let result
  try{
    result=convert(dir,mappings)
  }catch(e){
    if(apply){
      try{await retry(call,{action:'batchFailure',at:started,reason:e.code})}
      catch{throw new SyncError(e.message+'。云端未确认收到失败通知，请检查网络和采集身份','OFFLINE')}
    }
    throw e
  }
  const {at,outputs,unmatched}=result
  const summary=outputs.map(({snapshot,review})=>({
    brand:snapshot.brand,confirmed:snapshot.stock.length,unknown:snapshot.unknown.length,
    priceDifferences:review.priceDifferences.length,weeklyStyles:snapshot.shipments.length
  }))
  const payload={at,snapshots:outputs.map(o=>o.snapshot)}
  let status={dryRun:true}
  if(preflight||apply){
    status=await retry(call,{action:'checkBatch',...payload})
    if(status?.dryRun!==true||status.at!==at||!Array.isArray(status.brands))
      throw new SyncError('未收到双品牌试算结果，已停止提交')
  }
  if(apply&&status.brands.length)status=await retry(call,{action:'batch',...payload})
  else if(apply)status={changed:false}
  return {status,at,unmatched,summary,...(result.batchReview?{batchReview:result.batchReview}:{})}
}

function destination(mode,dir,source,settings=process.env){
  const stage=settings.STALL_SYNC_STAGE
  if(!['1','production'].includes(stage))throw new SyncError('正式同步未启用，请明确指定环境')
  if(!source||source!==settings.STALL_SYNC_ENV)throw new SyncError('目标环境不匹配')
  if(stage==='1'){
    if(dir==='rds-verified'||dir==='rds')throw new SyncError('真实数据库不能发送至共享隔离环境，请用本机试算')
    return 'sl2TestOperations'
  }
  if(dir!=='rds-verified')throw new SyncError('正式环境仅接受已核对的数据库来源')
  if(mode==='apply'){
    let enabled=false
    try{
      const file=path.join(root,'erp/private/sync-release.json')
      const policy=JSON.parse(fs.readFileSync(file,'utf8'))
      enabled=policy.enabled===true&&policy.environment===source&&policy.source===dir&&
        policy.destination==='stallOperations'&&policy.account===settings.STALL_SYNC_USER&&!!policy.account
    }catch{}
    if(!enabled)throw new SyncError('正式同步未启用，请核对授权与目标')
  }
  return 'stallOperations'
}

async function cloudCall(mode,dir,source){
  const name=destination(mode,dir,source)
  const channel=name==='stallOperations'?'production':'isolated'
  const {STALL_SYNC_ENV:env,STALL_SYNC_USER:username,STALL_SYNC_PASSWORD:password}=process.env
  if(!env||!username||!password)throw new SyncError('缺少独立同步身份或环境')
  const app=require('@cloudbase/js-sdk').init({env})
  const login=await app.auth.signInWithPassword({username,password})
  if(login.error||!login.data?.session)throw new SyncError('同步账号登录失败')
  const call=async data=>{
    if(destination(mode,dir,source)!==name)throw new SyncError('同步目标已改变，已停止')
    const {result}=await app.callFunction({name,data:{...data,destination:channel,environment:env}})
    if(!result.ok){
      if(result.code==='RETRY')throw Error('临时服务异常')
      throw new SyncError(result.message,result.code)
    }
    return result.data
  }
  const {roles,destination:target,environment}=await call({action:'syncSession'})
  if(target!==channel||environment!==env)throw new SyncError('云端环境与同步目标不一致')
  if(roles.length!==1 || roles[0]!=='sync')throw new SyncError('必须使用仅有同步权限的账号')
  return call
}

async function main(){
  const [mode,dir,source]=process.argv.slice(2)
  if(!dir||!source||!['local','check','apply'].includes(mode))
    throw new SyncError('用法 node operations/daily.js local 采集目录 对照表目录，或 check/apply 采集目录 环境ID')
  let call
  if(dir==='rds'&&mode==='apply')throw new SyncError('数据库尚在核对阶段，仅允许试算')
  if(mode==='local'){
    call=({brand})=>JSON.parse(fs.readFileSync(path.join(source,brand+'-mapping.json'),'utf8'))
  }else{
    call=await cloudCall(mode,dir,source)
  }
  const result=await sync(call,dir,{apply:mode==='apply',preflight:mode!=='local'})
  console.log(JSON.stringify(result))
}
if(require.main===module)main().then(()=>process.exit(0)).catch(e=>{
  console.error(e instanceof SyncError?e.message:'云端或来源不可用，未确认同步结果')
  process.exit(1)
})
module.exports={sync,convert,destination}
