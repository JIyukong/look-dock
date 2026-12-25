const test=require('node:test')
const assert=require('node:assert/strict')
const {recoveryCopy,relocateTestCopy}=require('../tools/recovery')
const {memory,form,now,brand}=require('./fixture')
const {staffRequest}=require('../operations/actions')
const {handle,userKey,inviteKey}=require('../cloudfunctions/stallShowroom/service')
const {brands}=require('../cloudfunctions/stallShowroom/domain')
function backup(){
  const store=memory()
  store.put('staff','admin',{uid:'prior',active:true})
  store.put('staff','sync',{uid:'old-machine',active:true})
  store.put('customers',userKey('prior-customer'),{active:true})
  store.put('stock','APECTA',{at:now,available:{},shipments:{}})
  const tables='customers invites catalog stock selections visits history reports staff audit drafts revisions'.split(' ')
  return Object.fromEntries(tables.map(t=>[t,store.list(t,{},'at',0,100).map(({id,value})=>({_id:id,value}))]))
}
test('还原记录不包含维护开关，保留目标环境的停写状态',()=>{
  const db=backup()
  for(const paused of [false,true]){
    db.staff.push({_id:'maintenance',value:{paused}})
    const safe=recoveryCopy(db,now+500)
    assert.ok(!safe.staff.some(r=>r._id==='maintenance'))
    assert.ok(safe.staff.some(r=>r._id==='admin'&&!r.value.active))
    db.staff.pop()
  }
})
test('离线迁移仅替换已核实的图片，拦截缺图、错品牌、未知引用和正式路径',()=>{
  const db=backup()
  const from='cloud://previous.invalid/sl2test/',to='cloud://other.invalid/sl2test/'
  const files=new Set()
  for(const {_id:brand,value} of db.catalog){
    const path=brand+'/'+'0'.repeat(32)+'.png'
    files.add('sl2test/'+path)
    value.waves[0].hero=from+path
    for(const item of value.products)item.images=[from+path]
    for(const look of value.looks)look.photos=[from+path]
  }
  const original=structuredClone(db)
  const moved=relocateTestCopy(db,from,to,files,now)
  assert.equal(moved.originals,2)
  assert.ok(moved.db.catalog.every(r=>r.value.waves[0].hero.startsWith(to+r._id+'/')))
  assert.deepEqual(db,original)
  assert.throws(()=>relocateTestCopy(db,from,to,new Set(),now),/缺少原图/)
  assert.throws(()=>relocateTestCopy(db,from,from,files,now),/目标与源/)
  assert.throws(()=>relocateTestCopy(db,from,to.replace('sl2test','sl2'),files,now))
  db.catalog[0].value.futureImage=db.catalog[0].value.waves[0].hero
  assert.throws(()=>relocateTestCopy(db,from,to,files,now),/未处理/)
  delete db.catalog[0].value.futureImage
  db.catalog[0].value.waves[0].hero=db.catalog[1].value.waves[0].hero
  assert.throws(()=>relocateTestCopy(db,from,to,files,now),/当前品牌/)
})
test('恢复副本不带入原授权、旧邀请码或旧库存，两品牌核对通过后一起恢复',async()=>{
  const original=backup(),before=structuredClone(original)
  const safe=recoveryCopy(original,now+500)
  assert.deepEqual(original,before)
  const store=memory({empty:true})
  for(const [table,rows] of Object.entries(safe))for(const {_id,value} of rows)store.put(table,_id,value)
  assert.ok(!store.get('invites',inviteKey(form.code)).enabled)
  await assert.rejects(handle(store,'other',form,now+501),/邀请码/)
  await assert.rejects(handle(store,'prior-customer',{action:'session'},now+501),{code:'REVOKED'})
  for(const [id,action] of [['prior','session'],['old-machine','syncSession']])
    await assert.rejects(staffRequest(store,id,{action},now+501),{code:'DENIED'})
  store.put('staff','admin',{active:true,uid:'new-owner'})
  const run=(action,params={})=>staffRequest(store,'new-owner',{brand,action,...params},now+1000)
  const snapshots=[]
  for(const b of brands){
    const m=await run('mapping',{brand:b})
    snapshots.push({brand:b,revision:m.revision,at:now+600,unknown:[],shipments:[],
      stock:m.products.flatMap(p=>p.variants.map(v=>({sku:p.sku,id:v.id,available:7})))})
  }
  await assert.rejects(run('stock',{snapshot:snapshots[0]}),/两个品牌/)
  await assert.rejects(run('batch',{at:now+500,snapshots:snapshots.map(s=>({...s,at:now+500}))}),/恢复后/)
  const partial=structuredClone(snapshots)
  partial[1].stock.pop()
  await assert.rejects(run('batch',{at:now+600,snapshots:partial}),/规格/)
  for(const b of brands)assert.equal((await run('stockStatus',{brand:b})).state,'failed')
  await run('batch',{at:now+600,snapshots})
  for(const b of brands)assert.equal((await run('stockStatus',{brand:b})).state,'ready')
  await assert.rejects(staffRequest(store,'prior',{action:'session'}),{code:'DENIED'})
})
test('备份缺集合、重复记录或库存时间异常时中止生成恢复副本',()=>{
  const db=backup()
  assert.throws(()=>recoveryCopy(db,now-1),/库存时间/)
  db.catalog.push(db.catalog[0])
  assert.throws(()=>recoveryCopy(db,now),/重复/)
  delete db.reports
  assert.throws(()=>recoveryCopy(db,now),/清单/)
})
test('历史备份中的临时授权和两品牌体验选款不会进入恢复资料',()=>{
  const db=backup()
  db.staff[0].value.trial={uid:'example',expires:now+1000}
  for(const name of brands){
    db.drafts.push({_id:'trial-'+name,value:{history:{entries:[{}]}}})
    db.drafts.push({_id:name,value:{draft:{brand:name}}})
  }
  const safe=recoveryCopy(db,now)
  assert.deepEqual(safe.drafts.map(d=>d._id),brands)
  assert.ok(safe.staff.every(row=>!row.value.trial&&!row.value.active))
})
