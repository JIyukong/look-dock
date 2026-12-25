const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const {execFileSync}=require('node:child_process')
const {memory,now,brand}=require('./fixture')
const {staffRequest}=require('../operations/actions')
const {sync}=require('../operations/daily')
const {display}=require('../cloudfunctions/stallShowroom/domain')

test('核对版 RDS 命令默认阻止正式写入，只有明确隔离标记才继续检查环境',()=>{
  const run=stage=>require('node:child_process').spawnSync(process.execPath,
    [path.resolve(__dirname,'../operations/daily.js'),'apply','rds-verified','invalid-test-target'],{
      encoding:'utf8',env:{...process.env,STALL_SYNC_STAGE:stage,STALL_SYNC_ENV:'different-target',
        STALL_SYNC_USER:'',STALL_SYNC_PASSWORD:''}
    })
  for(const stage of ['', '0', 'true']){
    const result=run(stage)
    assert.equal(result.status,1)
    assert.match(result.stderr,/正式同步未启用/)
  }
  assert.match(run('1').stderr,/目标环境不匹配/)
})

test('RDS 试算阶段禁止写入，连同步失败标记也不能写',async()=>{
  let calls=0
  await assert.rejects(sync(()=>{calls++},'rds',{apply:true}),/仅允许试算/)
  assert.equal(calls,0)
})

function setup(){
  const store=memory()
  store.put('staff','sync',{uid:'syncer',active:true})
  return {store,call:(event,clock=now)=>staffRequest(store,'syncer',event,clock)}
}
test('RDS 模拟三表到客户展厅，按品牌核对现货、热销、报单与乱序重试',async()=>{
  const {store,call}=setup()
  const {handle}=require('../cloudfunctions/stallShowroom/service')
  const {form}=require('./fixture')
  const at=now+1000
  const mappings=await Promise.all([brand,'APECTA'].map(brand=>call({brand,action:'mapping'})))
  const batches=JSON.parse(execFileSync(process.env.STALL_PYTHON||'python',
    ['-X','utf8','-m','tests.rds_fixture'],{input:JSON.stringify({mappings,at}),encoding:'utf8'}))
  const apply=b=>call({action:'batch',at:b.at,snapshots:b.outputs.map(o=>o.snapshot)},at)
  assert.equal((await apply(batches[0])).changed,true)
  await handle(store,'synthetic',form,at)
  for(const [brand,id,available,top] of [['WELOVER','25195_1M',2,'25195'],['APECTA','A001_1M',4,'A0']]){
    const shop=(action,args={})=>handle(store,'synthetic',{brand,action,...args},at)
    assert.equal((await shop('browse')).hot[0],top)
    const cart=await shop('select',{changes:[{id,qty:10}]})
    assert.equal(cart[0].count,available)
    const receipt=await shop('report')
    assert.equal(receipt.rows[0].qty,10)
    assert.ok(receipt.confirmation.includes('预计 '+(10-available)+' 件需预订'))
  }
  assert.equal((await apply(batches[1])).changed,false)
  const before=store.get('stock',brand)
  batches[1].outputs[0].snapshot.stock[0].available++
  await assert.rejects(apply(batches[1]),/重复或过时/)
  assert.deepEqual(store.get('stock',brand),before)
})
test('首次同步失败仍可恢复；旧失败通知不能覆盖较新状态',async()=>{
  const {store,call}=setup()
  store.put('stock',brand,null)
  await call({action:'failure',brand,at:now-100})
  await assert.rejects(call({action:'failure',brand,at:now-101}),/过时/)
  const m=await call({action:'mapping',brand})
  const stock=m.products.flatMap(p=>p.variants.map(v=>({id:v.id,sku:p.sku,available:2})))
  const snapshot={brand,at:now,stock,shipments:[],unknown:[],revision:m.revision}
  const apply=extra=>call({action:'stock',brand,snapshot:{...snapshot,...extra}})
  await assert.rejects(apply({stock:[]}),/不完整/)
  await assert.rejects(apply({revision:'old'}),/变更/)
  await assert.rejects(apply({stock:stock.slice(1)}),/覆盖/)
  await assert.rejects(apply({at:now-37*3600000}),/过早/)
  await assert.rejects(apply({at:now-101}),/失败时间/)
  assert.equal(store.get('stock',brand).failed,true)
  await apply({stock:stock.slice(1),unknown:[stock[0].id]})
  assert.equal(store.get('stock',brand).unknown,1)
  const partial=await call({action:'stockStatus',brand})
  assert.equal(partial.pending,1)
  assert.equal(partial.products[0].variants[0].available,null)
  assert.equal(partial.products[0].variants[1].available,2)
  const expired=await call({action:'stockStatus',brand},now+49*3600000)
  assert.equal(expired.state,'expired')
  assert.equal(expired.count,expired.pending)
  assert.equal(expired.products[0].variants[1].available,null)
  assert.equal(store.get('stock',brand).at,now)
})
test('两个品牌用同一事务，任一规格缺失、版本变化均不能提交',async()=>{
  const {store,call}=setup()
  const at=now+1
  const snapshots=[]
  for(const name of [brand,'APECTA']){
    const m=await call({action:'mapping',brand:name})
    snapshots.push({brand:name,at,revision:m.revision,shipments:[],unknown:[],
      stock:m.products.flatMap(p=>p.variants.map(v=>({sku:p.sku,id:v.id,available:2})))})
  }
  const apply=()=>call({action:'batch',at,snapshots},at)
  snapshots[1].unknown=['bad']
  await assert.rejects(apply(),/规格/)
  assert.equal(store.get('stock',brand).at,now)
  snapshots[1].unknown=[]
  snapshots[1].revision='wrong'
  await assert.rejects(apply(),/变更/)
  assert.equal(store.get('stock',brand).at,now)
})
test('上一周和超过两天的出货均不显示为实时周榜',()=>{
  const {store}=setup()
  const stock=store.get('stock',brand),catalog=store.get('catalog',brand)
  assert.deepEqual(display(catalog,stock,now+3*86400000).hot,[])
  assert.deepEqual(display(catalog,{...stock,at:now-11*3600000},now).hot,[])
})
test('三份 Excel 到两品牌库存与周榜，重跑幂等，漏采标记失败保留上次记录',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'stalllook-test-'))
  // Keep cleanup limited to these exact fixture files.
  const stamp=new Date()
  const timeInChina=new Date(stamp.getTime()+8*3600000)
  if(timeInChina.getUTCHours()===0&&timeInChina.getUTCMinutes()<6)return t.skip('本次跨午夜，等待新一轮采集')
  const date=execFileSync(process.env.STALL_PYTHON||'python',['-X','utf8','-m','tests.daily_fixture',dir,stamp.toISOString()],{encoding:'utf8'}).trim()
  const files=['商品款号','销售明细','当前库存'].map(label=>{
    const folder=path.join(dir,label,date)
    return path.join(folder,fs.readdirSync(folder)[0])
  })
  t.after(()=>{for(const file of files){
    if(fs.existsSync(file))fs.unlinkSync(file)
    fs.rmdirSync(path.dirname(file));fs.rmdirSync(path.dirname(path.dirname(file)))
  }fs.rmdirSync(dir)})
  const {store,call}=setup()
  store.put('stock',brand,null)
  const send=event=>call(event,Date.now())
  const initial=await sync(send,dir)
  assert.equal(initial.status.dryRun,true)
  assert.equal(store.get('stock',brand),null)
  const result=await sync(send,dir,{apply:true})
  assert.equal(result.status.changed,true)
  const stock=store.get('stock',brand)
  assert.equal(stock.available['25195_1M'],2)
  assert.equal(stock.unknown,3)
  assert.equal(stock.shipments['25195'],8)
  assert.equal(store.get('stock','APECTA').available['A001_1M'],2)
  assert.equal((await sync(send,dir,{apply:true})).status.changed,false)
  fs.unlinkSync(files[2])
  await assert.rejects(sync(send,dir,{apply:true}),/缺少今天/)
  assert.equal(store.get('stock',brand).failed,true)
  assert.equal(store.get('stock',brand).at,stock.at)
  assert.equal(store.get('stock','APECTA').failed,true)
  const fault=await send({action:'stockStatus',brand})
  assert.equal(fault.message,'未收到当天库存表')
  assert.equal(fault.pending,fault.count)
  assert.equal(fault.at,stock.at)
  assert.ok(fault.failedAt>fault.at)
  const view=display(store.get('catalog',brand),store.get('stock',brand),Date.now())
  assert.equal(view.freshness,'failed')
  assert.deepEqual(view.hot,[])
  assert.equal(view.products[0].variants[0].count,null)
})
test('采集错误只接受预设类别，明细不外泄，失败通知送达不明时本机提示',async()=>{
  const {store,call}=setup()
  await call({action:'batchFailure',at:now,reason:'local-file-path'},now)
  assert.equal(store.get('stock','APECTA').reason,'SOURCE')
  const send=event=>event.action==='batchFailure'?Promise.reject(Error('OFFLINE')):call(event,Date.now())
  await assert.rejects(sync(send,path.join(os.tmpdir(),'missing-'+Date.now()),{apply:true}),/云端未确认收到失败通知/)
})

test('试算执行完整双品牌验证，坏快照或过期上架版本被拒，正常试算不写库存及审计',async()=>{
  const {store,call}=setup(),at=now+1
  const snapshots=[]
  for(const name of [brand,'APECTA']){
    const {products,revision}=await call({action:'mapping',brand:name})
    snapshots.push({brand:name,revision,at,unknown:[],shipments:[],
      stock:products.flatMap(p=>p.variants.map(v=>({id:v.id,sku:p.sku,available:1})))})
  }
  const event={at,snapshots,action:'checkBatch'}
  const before=store.get('stock',brand)
  assert.deepEqual(await call(event,at),{dryRun:true,brands:[brand,'APECTA'],at})
  assert.deepEqual(store.get('stock',brand),before)
  assert.equal(store.get('stock','APECTA'),undefined)
  assert.deepEqual(store.list('audit',{},'at',0,10),[])
  const bad=structuredClone(event)
  bad.snapshots[1].stock.pop()
  await assert.rejects(call(bad,at),/覆盖/)
  bad.snapshots[1].revision='old'
  await assert.rejects(call(bad,at),/变更/)
  await call({...event,action:'batch'},at)
  assert.deepEqual((await call(event,at)).brands,[])
})
test('旧表格命令缺少明确环境时拒绝联网，真实数据库禁止发往共享隔离库',()=>{
  const {destination}=require('../operations/daily')
  const base={STALL_SYNC_ENV:'sample'}
  const target=(stage,dir='excel',mode='apply')=>destination(mode,dir,'sample',{...base,STALL_SYNC_STAGE:stage})
  for(const stage of [undefined,'','0','true'])assert.throws(()=>target(stage),/正式同步未启用/)
  assert.equal(target('1'),'sl2TestOperations')
  assert.throws(()=>target('1','rds-verified'),/真实/)
  assert.throws(()=>target('1','rds-verified','check'),/真实/)
  assert.throws(()=>target('production','excel'),/核对/)
  assert.throws(()=>target('production','rds-verified'),/正式同步未启用/)
  assert.equal(target('production','rds-verified','check'),'stallOperations')
})

test('云端同步身份每次都须匹配实际环境和集合，旧版请求不得更新库存或写入失败',async()=>{
  const {store,call}=setup()
  store.environment='example'
  const target={environment:'example',destination:'production'}
  const before=store.get('stock',brand)
  for(const action of ['syncSession','mapping','checkBatch','batch','stock','failure','batchFailure']){
    for(const wrong of [{},{...target,environment:'elsewhere'},{...target,destination:'isolated'}]){
      await assert.rejects(call({action,brand,at:now+1,...wrong},now+1),{code:'DENIED'})
    }
  }
  assert.deepEqual(store.get('stock',brand),before)
  assert.deepEqual(await call({action:'syncSession',...target}),{roles:['sync'],...target})
  store.temporary=true
  store.put('staff','sync',{uid:'syncer',active:true,expires:now+10000})
  await assert.rejects(call({action:'syncSession',...target}),{code:'DENIED'})
  const stage={...target,destination:'isolated'}
  assert.deepEqual(await call({action:'syncSession',...stage}),{roles:['sync'],...stage})
  store.environment=undefined
  await assert.rejects(call({action:'syncSession',...stage}),{code:'DENIED'})
})

test('正式开关按账号、来源和环境绑定，停用或读取异常立即停止，均使用虚构配置',t=>{
  const {destination}=require('../operations/daily')
  const env={STALL_SYNC_STAGE:'production',STALL_SYNC_ENV:'demo',STALL_SYNC_USER:'demo-sync'}
  const policy={enabled:true,environment:'demo',source:'rds-verified',destination:'stallOperations',account:'demo-sync'}
  const run=()=>destination('apply','rds-verified','demo',env)
  let value=JSON.stringify(policy)
  t.mock.method(fs,'readFileSync',file=>{
    assert.equal(file,path.resolve(__dirname,'../erp/private/sync-release.json'))
    return value
  })
  assert.equal(run(),'stallOperations')
  for(const wrong of [{account:'other'},{enabled:false},{enabled:'true'},{environment:'other'},{source:'excel'},{destination:'sl2TestOperations'}]){
    value=JSON.stringify({...policy,...wrong})
    assert.throws(run,/正式同步未启用/)
  }
  value='{'
  assert.throws(run,/正式同步未启用/)
})
