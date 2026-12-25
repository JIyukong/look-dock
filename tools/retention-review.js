'use strict'
// Read an offline inventory only. Output contains no customer identifiers or personal fields.
const {anniversary}=require('../cloudfunctions/stallShowroom/activity')
const {week,brands}=require('../cloudfunctions/stallShowroom/domain')
const {selectionKey}=require('../cloudfunctions/stallShowroom/service')
const assert=require('node:assert/strict')
function review(db,backups,now=Date.now()){
  assert.ok(Number.isSafeInteger(now)&&now>0)
  const counts={profiles:0,heldRevocations:0,likes:0,cartLines:0,events:0,weeks:0,
    reports:0,historyEntries:0,backups:0,manual:0}
  const due=new Set(),known=new Map()
  function valid(at){
    const ok=Number.isSafeInteger(at)&&at>0&&at<=now&&Number.isFinite(anniversary(at))
    if(!ok)counts.manual++
    return ok
  }
  for(const table of ['customers','selections','visits','reports','history']){
    assert.ok(Array.isArray(db[table]))
    const keys=new Set()
    for(const row of db[table]){
      assert.ok(row.value&&typeof row._id==='string'&&row._id&&!keys.has(row._id))
      keys.add(row._id)
    }
  }
  for(const {_id,value:v} of db.customers){
    for(const b of brands)known.set(selectionKey(_id,b),{customer:_id,brand:b,test:v.test===true})
    if(v.test===true)continue
    if(!valid(v.joined)||!valid(v.lastVisit))continue
    if(v.lastVisit<v.joined||typeof v.active!=='boolean'){counts.manual++;continue}
    if(anniversary(v.lastVisit)<=now){
      counts.profiles++
      if(!v.active)counts.heldRevocations++
      due.add(_id)
    }
  }
  for(const table of ['selections','visits'])for(const {_id,value:v} of db[table]){
    const who=known.get(_id)
    if(!who||who.brand!==v.brand||who.customer!==v.customer){counts.manual++;continue}
    if(who.test)continue
    if(table==='selections'){
      if(due.has(v.customer)){
        counts.likes+=v.likes.length
        counts.cartLines+=v.cart.length
      }
    }else{
      for(const e of v.events)if(valid(e.at)&&week(e.at)<week(now)-7)counts.events++
      for(const w of v.weeks){
        if(!Number.isSafeInteger(w.period)||w.period<0||w.period>week(now))counts.manual++
        else if(w.period<week(now)-7)counts.weeks++
      }
    }
  }
  const reports=new Map()
  for(const {_id,value:v} of db.reports){
    const who=known.get(v.owner)
    if(!who||who.brand!==v.data?.brand){counts.manual++;continue}
    if(who.test||!valid(v.data.created))continue
    reports.set(_id,v)
    if(anniversary(v.data.created)<=now)counts.reports++
  }
  for(const {_id,value:v} of db.history){
    if(known.get(_id)?.test)continue
    for(const e of v.entries){
      const match=reports.get(e.id)
      if(!match||match.owner!==_id||match.data.created!==e.created){counts.manual++;continue}
      if(anniversary(e.created)<=now)counts.historyEntries++
      reports.delete(e.id)
    }
  }
  counts.manual+=reports.size
  for(const at of backups)if(valid(at)&&now-at>=30*86400000)counts.backups++
  return counts
}
module.exports=review
if(require.main===module){
  const fs=require('node:fs')
  const load=file=>JSON.parse(fs.readFileSync(file,'utf8'))
  try{
    if(process.argv.length!==4)throw Error()
    console.log(JSON.stringify(review(load(process.argv[2]),load(process.argv[3]))))
  }catch{
    console.error('请输入离线集合文件和备份时间数组，检查记录结构。未写入任何数据。')
    process.exitCode=1
  }
}
