'use strict'
// Ephemeral isolated drill. No caller-supplied identities, paths, customer data or codes.
const wx=require('wx-server-sdk')
const {handle,userKey,inviteKey}=require('./service')
const {checkMaintenance}=require('./domain')
const crypto=require('node:crypto')
const assert=require('node:assert/strict')
const {gate,env,expires}=require('./guard.json')
wx.init({env,throwOnNotFound:false})
const db=wx.database({throwOnNotFound:false})
exports.main=async event=>{
  if((process.env.SCF_NAMESPACE||process.env.TCB_ENV)!==env||Date.now()>=expires||typeof event?.key!=='string'||
    crypto.createHash('sha256').update(event.key).digest('hex')!==gate)
    return {denied:true,namespace:process.env.SCF_NAMESPACE===env,tcb:process.env.TCB_ENV===env}
  const tag=crypto.randomBytes(12).toString('hex')
  const code=crypto.randomBytes(6).toString('hex').toUpperCase()
  const ids=[tag+'a',tag+'b']
  const keys=[inviteKey(code),...ids.map(userKey)]
  const doc=(context,index)=>context.collection('sl2test_drafts').doc('race-'+tag+'-'+index)
  const get=async(context,index)=>(await doc(context,index).get()).data
  const index=(table,id)=>{
    const i=keys.indexOf(id)
    assert.ok(i>=0&&table===(i===0?'invites':'customers'))
    return i
  }
  let reads=0
  const store={temporary:true,testProfile:{surname:'测试',city:'测试',phone:'13800000000',kind:'实体店'},
    transaction:fn=>db.runTransaction(async t=>{
      await checkMaintenance(t,'sl2test_')
      return fn({
        get:async(table,id)=>{
          const row=await get(t,index(table,id))
          if(row)assert.equal(row.tag,tag)
          if(table==='invites')reads++
          return row?.value??null
        },
        put:(table,id,value)=>doc(t,index(table,id)).set({data:{tag,value}})
      })
    })}
  let result
  try{
    await db.runTransaction(async t=>{
      await checkMaintenance(t,'sl2test_')
      for(let i=0;i<3;i++)assert.ok(!await get(t,i))
      await doc(t,0).set({data:{tag,value:{enabled:true,test:true,expires:Date.now()+60000}}})
    })
    const register=i=>handle(store,ids[i],{action:'register',code,consent:true})
    const pair=await Promise.allSettled([register(0),register(1)])
    const won=pair.findIndex(r=>r.status==='fulfilled'&&r.value.registered)
    const initialReads=reads
    assert.equal(pair.filter(r=>r.status==='fulfilled').length,1)
    assert.ok(won>=0)
    const rejected=pair[1-won].reason?.code==='INVALID'
    await assert.rejects(register(1-won),err=>err.code==='INVALID'&&err.message.includes('已使用'))
    assert.equal((await register(won)).registered,true)
    assert.equal((await get(db,0)).value.owner,keys[won+1])
    assert.equal((await get(db,won+1)).value.active,true)
    assert.ok(!await get(db,2-won))
    const reason=pair[1-won].reason
    result={winners:1,initialReads,rejected,retryRejected:true,ownerMatches:true,
      errorCode:String(reason?.errCode||reason?.code||'unknown').slice(0,40),
      conflict:/conflict/i.test(String(reason?.message))}
  }finally{
    await db.runTransaction(async t=>{
      const owned=[]
      for(let i=0;i<3;i++){
        const row=await get(t,i)
        if(row?.tag===tag)owned.push(i)
      }
      for(const i of owned)await doc(t,i).remove()
    })
    for(let i=0;i<3;i++)assert.ok(!await get(db,i))
  }
  return {...result,clean:true}
}
