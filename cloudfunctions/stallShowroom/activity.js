'use strict'
const {week}=require('./domain')

// Twelve calendar months in Beijing. Feb 29 reaches its anniversary on Feb 28.
function anniversary(at){
  if(!Number.isSafeInteger(at)||at<=0)return NaN
  const offset=8*3600000
  const d=new Date(at+offset)
  const month=d.getUTCMonth()
  d.setUTCFullYear(d.getUTCFullYear()+1)
  if(d.getUTCMonth()!==month)d.setUTCDate(0)
  return d.getTime()-offset
}
function retained(at,now){
  return at<=now&&now<anniversary(at)
}
function expiredProfile(customer,now){
  // Legacy accounts lack a reliable last visit. They require a separate review.
  return (customer.notice==='v3'||customer.lastVisit!==undefined)&&!(now<anniversary(customer.lastVisit))
}
function recentEvents(events,now){
  return (events||[]).filter(e=>Number.isSafeInteger(e.at)&&e.at<=now&&week(e.at)>=week(now)-7).slice(0,100)
}

// Count distinct buyers, not page requests. Keep only the most recent eight weeks.
async function record(tx,context,event,cart=[],catalog){
  const {customer,brand,key,now,test}=context
  if(test)return
  const row=await tx.get('visits',key)||{customer,brand,events:[],weeks:[]}
  const period=week(now)
  row.weeks=(row.weeks||[]).filter(w=>w.period>=period-7)
  let active=row.weeks.find(w=>w.period===period)
  if(active&&event.action==='browse')return
  if(!active){
    active={period}
    row.weeks.push(active)
  }
  if(event.action==='view'){
    row.events=[{kind:event.kind,id:event.id,at:now},...recentEvents(row.events,now).slice(0,99)]
    active.viewed=true
  }
  if(event.action==='favorite'&&event.on)active.favorited=true
  if(event.action==='report')active.reported=true
  if(event.action==='select'&&event.changes.some(c=>c.qty>0)){
    active.selected=true
    const looks=new Set(event.changes.filter(c=>c.look&&c.qty>0).map(c=>c.look))
    for(const look of looks){
      active.styled=true
      const linked=new Set(catalog.looks.find(l=>l.id===look)?.skus||[])
      const styles=new Set(cart.filter(line=>line.look===look&&line.lookWeek===period&&linked.has(line.sku)
        &&catalog.products.some(p=>p.sku===line.sku&&p.variants.some(v=>v.id===line.id))).map(line=>line.sku))
      if(styles.size>=2)active.combined=true
    }
  }
  await tx.put('visits',key,row)
}

function summarize(rows,now){
  const period=week(now)
  const stats={period,previous:0,returned:0,visitors:0,viewed:0,favorited:0,selected:0,styled:0,combined:0,reported:0}
  for(const {value} of rows){
    const weeks=value.weeks||[]
    const current=weeks.find(w=>w.period===period)
    if(weeks.some(w=>w.period===period-1)){
      stats.previous++
      if(current)stats.returned++
    }
    if(!current)continue
    stats.visitors++
    for(const k of ['viewed','favorited','selected','styled','combined','reported'])if(current[k])stats[k]++
  }
  return stats
}
module.exports={record,summarize,anniversary,retained,expiredProfile,recentEvents}
