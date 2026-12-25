'use strict'
// Included only in the isolated test function. Uses an independent scratch draft per brand.
async function ownerPreview(store,namespace,openid,event,handle,userKey,check,now=Date.now()){
  check(store.temporary===true&&namespace==='sl2test_'&&!!openid,'仅限隔离验收','LOGIN')
  check(event.action!=='register','验收无需注册','LOGIN')
  const uid='mp_'+userKey(namespace+':employee:'+openid).slice(0,28)
  return store.transaction(async tx=>{
    const binding=await tx.get('staff','admin')
    const trial=binding?.trial
    check(trial?.uid===uid&&Number.isSafeInteger(trial.expires)&&trial.expires>now,
      '客户视角验收未开启或已结束','LOGIN')
    const brand=event.brand
    check(['WELOVER','APECTA'].includes(brand),'品牌不正确')
    const key='trial-'+brand
    const saved=await tx.get('drafts',key)
    const state=saved?.expires===trial.expires?saved:{expires:trial.expires,reports:{},history:{entries:[]}}
    let changed=false
    const virtual={
      temporary:true,
      transaction:work=>work({
        get:async(table,id)=>{
          if(table==='customers')return {active:true,test:true}
          if((table==='catalog'||table==='stock')&&id===brand)return tx.get(table,id)
          if(table==='reports')return state.reports[id]
          if(table==='history'||table==='selections')return state[table]
          check(false,'验收不支持此操作')
        },
        put:async(table,id,value)=>{
          if(table==='reports')state.reports[id]=value
          else if(table==='history'||table==='selections')state[table]=value
          else check(false,'验收不可修改业务资料')
          changed=true
        }
      })
    }
    const response=await handle(virtual,'trial:'+uid+':'+trial.expires,event,now)
    if(changed){
      for(const row of state.history.entries.splice(10))delete state.reports[row.id]
      check(Buffer.byteLength(JSON.stringify(state))<750000,'验收数据过多，请减少选款')
      await tx.put('drafts',key,state)
    }
    return response
  })
}
module.exports=ownerPreview
