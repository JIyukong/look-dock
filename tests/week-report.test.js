const test=require('node:test')
const assert=require('node:assert/strict')
const {memory,form,now,brand}=require('./fixture')
const {staffRequest}=require('../operations/actions')
const {handle}=require('../cloudfunctions/stallShowroom/service')
const {week}=require('../cloudfunctions/stallShowroom/domain')
const weeklyReport=require('../miniprogram/pages/staff/weekly')
const day=86400000
function setup(){
  const db=memory()
  db.put('staff','admin',{uid:'manager',active:true})
  const report=()=>weeklyReport((action,page)=>staffRequest(db,'manager',{action,...page,brand},now))
  return {db,report}
}
test('跨周后台刷新不增加回访，主动重新浏览才计入，周一日期准确',async()=>{
  const {db,report}=setup()
  await handle(db,'buyer',form,now-day)
  const visit=(time,passive)=>handle(db,'buyer',{action:'browse',brand,passive},time)
  await visit(now-day,false)
  await visit(now,true)
  const a=await report()
  assert.equal(a.trend.length,7)
  assert.equal(a.trend[0].monday,'2026-12-21')
  assert.equal(a.trend[1].monday,'2026-12-14')
  assert.equal(a.trend[1].visitors,1)
  assert.equal(a.trend[0].returned,'0.0%（0/1）')
  assert.equal(a.trend[0].combined,'无样本')
  await visit(now,false)
  await visit(now,false)
  assert.equal((await report()).trend[0].returned,'100.0%（1/1）')
})
test('跨页先汇总独立人数再算比例，不平均每页百分数，品牌分开',async()=>{
  const {db,report}=setup(),period=week(now)
  for(let i=0;i<102;i++){
    const weeks=[{period:period-1}]
    if(i<101)weeks.push({period,styled:true,combined:i<31,reported:i<10})
    db.put('visits',String(i),{brand,customer:i.toString(16).padStart(32,'0'),weeks})
  }
  db.put('visits','other',{brand:'APECTA',weeks:[{period,reported:true}]})
  const result=await report()
  assert.equal(result.trend[0].visitors,101)
  assert.equal(result.trend[0].reported,10)
  assert.equal(result.trend[0].combined,'30.7%（31/101）')
  assert.equal(result.trend[0].returned,'99.0%（101/102）')
  assert.equal(result.trend[1].visitors,102)
  assert.equal(result.trend[1].returned,'无样本')
})
test('跨星期翻页拒绝拼接两个时间窗口',async()=>{
  await assert.rejects(weeklyReport((action,{offset})=>({trend:[{period:offset}],more:!offset,next:'f'.repeat(32)})),/刷新/)
})

test('翻页中新增排在第一页的访客，已统计的回访和整套选款不被重复计数',async()=>{
  const {db,report}=setup(),period=week(now)
  function add(i){
    const customer=i.toString(16).padStart(32,'0')
    db.put('visits',customer,{brand,customer,weeks:[{period:period-1},{period,styled:true,combined:i===1}]})
  }
  for(let i=0;i<101;i++)add(i)
  let pages=0
  const result=await weeklyReport(async(action,page)=>{
    const data=await staffRequest(db,'manager',{action,...page,brand},now)
    if(++pages===1)add(120)
    return data
  })
  assert.equal(result.current.combined,1)
  assert.equal(result.current.returned,101)
  assert.equal((await report()).current.returned,102)
})
