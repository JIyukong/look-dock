'use strict'
async function weeklyReport(call){
  const totals=[]
  let after
  for(let offset=0;;offset+=100){
    const {trend,more,next}=await call('insights',after?{offset,after}:{offset})
    trend.forEach((week,i)=>{
      const t=totals[i]||(totals[i]={period:week.period})
      if(t.period!==week.period)throw Error('已进入新的一周，请刷新')
      for(const key of Object.keys(week))if(key!=='period')t[key]=(t[key]||0)+week[key]
    })
    if(!more)break
    if(!next||(after&&next>=after))throw Error('统计翻页已变化，请刷新')
    after=next
  }
  const fraction=(n,d)=>d?(n*100/d).toFixed(1)+'%（'+n+'/'+d+'）':'无样本'
  return {current:totals[0],trend:totals.map((w,i)=>({
    monday:new Date((w.period*7-3)*86400000).toISOString().slice(0,10),
    current:i===0,visitors:w.visitors,reported:w.reported,
    returned:fraction(w.returned,w.previous),combined:fraction(w.combined,w.styled)
  }))}
}
if(typeof module!=='undefined')module.exports=weeklyReport
