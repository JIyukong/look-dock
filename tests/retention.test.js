const test=require('node:test')
const assert=require('node:assert/strict')
const {memory,form,brand,now}=require('./fixture')
const {handle,userKey}=require('../cloudfunctions/stallShowroom/service')
const {anniversary,recentEvents}=require('../cloudfunctions/stallShowroom/activity')
const {staffRequest}=require('../operations/actions')
const review=require('../tools/retention-review')
const {selectionKey}=require('../cloudfunctions/stallShowroom/service')
test('离线期限核对不写入原件，不披露姓名，撤权与历史报单需单独处理',()=>{
  const customer='private',key=selectionKey(customer,brand)
  const db={customers:[{_id:customer,value:{active:false,joined:now,lastVisit:now}},
      {_id:'legacy',value:{joined:now,active:true}}],
    selections:[{_id:key,value:{customer,brand,likes:[{}],cart:[{},{}]}}],
    visits:[{_id:key,value:{customer,brand,events:[{at:now}],weeks:[{period:1}]}}],
    reports:[{_id:'id',value:{owner:key,data:{brand,created:now}}}],
    history:[{_id:key,value:{entries:[{id:'id',created:now}]}}]}
  const copy=structuredClone(db),end=anniversary(now)
  const limit=end-30*86400000
  assert.deepEqual(review(db,[limit,limit+1],end),{profiles:1,heldRevocations:1,likes:1,cartLines:2,
    events:1,weeks:1,reports:1,historyEntries:1,backups:1,manual:1})
  assert.deepEqual(db,copy)
  db.history[0].value.entries[0].created++
  assert.equal(review(db,[],end).historyEntries,0)
  assert.equal(review(db,[],end).manual,3)
})

test('按北京时间计算周年，闰日取次年二月末，浏览保留当周及前七周',()=>{
  assert.equal(anniversary(Date.parse('2024-02-29T01:00:00+08:00')),Date.parse('2025-02-28T01:00:00+08:00'))
  const monday=Date.parse('2026-12-21T00:00:00+08:00')
  const start=monday-49*86400000
  assert.deepEqual(recentEvents([{at:start-1},{at:start},{at:monday+1}],monday),[{at:start}])
})
test('主动访问另一品牌延长客户资格，报单独立到期，静默刷新不延期',async()=>{
  const db=memory()
  db.put('staff','admin',{uid:'owner',active:true})
  const buyer=(action,params={},at=now)=>handle(db,'buyer',{action,brand,...params},at)
  await handle(db,'buyer',form,now)
  await buyer('select',{changes:[{id:'W0',qty:1}]})
  const report=await buyer('report')
  const deadline=anniversary(now)
  await buyer('browse',{brand:'APECTA'},deadline-1)
  assert.equal((await buyer('history',{},deadline)).length,0)
  await assert.rejects(buyer('receipt',{id:report.id},deadline+1),/到期/)
  const end=anniversary(deadline)
  await buyer('browse',{passive:true},end-1)
  await assert.rejects(buyer('session',{},end),/到期/)
  assert.equal((await staffRequest(db,'owner',{action:'customers'},end)).rows.length,0)
  await assert.rejects(staffRequest(db,'owner',{action:'contact',customer:userKey('buyer')},end),/到期/)
})
