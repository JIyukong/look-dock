'use strict'
const cloud=require('wx-server-sdk')
const tcb=require('@cloudbase/node-sdk')
const {BusinessError,checkMaintenance}=require('./domain')
const {handle}=require('./service')
const attachLinks=require('./media')
cloud.init({env:cloud.DYNAMIC_CURRENT_ENV,throwOnNotFound:false})
const db=cloud.database({throwOnNotFound:false})
const namespace=process.env.STALL_NAMESPACE
const store={
  temporary:namespace==='sl2test_',
  transaction(fn) {
    if(!['sl2_','sl2test_'].includes(namespace))throw new Error('Missing collection namespace')
    return db.runTransaction(async transaction=>{
      await checkMaintenance(transaction,namespace,'showroom')
      const doc=(table,id)=>transaction.collection(namespace+table).doc(id)
      return fn({
        async get(table,id) {
          const {data}=await doc(table,id).get()
          return data?.value ?? null
        },
        async put(table,id,value) {
          await doc(table,id).set({data:{value}})
        }
      })
    })
  }
}
// This function must only be callable from the bound WeChat Mini Program.
exports.main=async (event,context)=>{
  let current
  try{current=tcb.parseContext(context)}catch{current={}}
  const {WX_OPENID:OPENID,WX_APPID:APPID}=current.environment||current.environ||{}
  if(typeof OPENID!=='string'||!OPENID || !APPID || APPID!==process.env.STALL_APPID) {
    return {ok:false,code:'LOGIN',message:'微信身份核验失败'}
  }
  try {
    if(!process.env.STALL_MEDIA_PREFIX?.endsWith('/'+namespace?.slice(0,-1)+'/'))throw Error('Invalid namespace')
    const identity=namespace==='sl2test_'?'sl2test:'+OPENID:OPENID
    const data=await handle(store,identity,event)
    return {ok:true,data:await attachLinks(cloud,event.action,data,process.env.STALL_MEDIA_PREFIX)}
  } catch(err) {
    if (err instanceof BusinessError) return {ok:false,code:err.code,message:err.message}
    console.error('showroom failed',err.errCode || 'INTERNAL')
    return {ok:false,code:'RETRY',message:'暂时无法处理，请稍后重试'}
  }
}
