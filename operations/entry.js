'use strict'
const wx=require('wx-server-sdk')
const tcb=require('@cloudbase/node-sdk')
const {staffRequest}=require('./actions')
const {check,BusinessError,checkMaintenance}=require('../cloudfunctions/stallShowroom/domain')
wx.init({env:wx.DYNAMIC_CURRENT_ENV,throwOnNotFound:false})
const db=wx.database({throwOnNotFound:false})
const namespace=process.env.STALL_NAMESPACE
const store={
  desktopRelease:namespace==='sl2_'?(typeof STALL_PC_RELEASE==='string'?STALL_PC_RELEASE:''):null,
  environment:process.env.SCF_NAMESPACE||process.env.TCB_ENV,
  temporary:namespace==='sl2test_',
  transaction:run=>db.runTransaction(async t=>{
    const {showroomPaused}=await checkMaintenance(t,namespace)
    const doc=(table,key)=>t.collection(namespace+table).doc(key)
    return run({showroomPaused,
      get:async(table,key)=>(await doc(table,key).get()).data?.value??null,
      put:(table,key,value)=>doc(table,key).set({data:{value}})
    })
  }),
  async list(table,where,order,offset,limit,after){
    if(after)where={...where,['value.'+order]:db.command.lt(after)}
    const fields={
      visits:['customer','weeks'],
      revisions:['archived','catalog.products.sku'],
      customers:['city','surname','kind','joined','active','phone','notice','lastVisit'],
      invites:['tail','test','created','expires','owner','enabled']
    }
    const projection={_id:true}
    for(const key of fields[table])projection['value.'+key]=true
    const {data}=await db.collection(namespace+table).where(where).orderBy('value.'+order,'desc')
      .orderBy('_id','asc').skip(offset).limit(limit).field(projection).get()
    return data.map(({_id,value})=>({id:_id,value}))
  }
}
function checkPath(id,brand){
  const prefix=process.env.STALL_MEDIA_PREFIX
  check(prefix?.startsWith('cloud://')&&prefix.endsWith('/'+namespace.slice(0,-1)+'/'),'云存储未配置')
  check(typeof id==='string'&& id.startsWith(prefix+brand+'/') &&
    /^[a-f0-9-]+\.(jpg|png|webp)$/.test(id.slice(prefix.length+brand.length+1)),'只能使用本品牌已上传图片')
}
exports.main=async(event,context)=>{
  try{
    const parsed=tcb.parseContext(context)
    const identity=parsed.environment||parsed.environ||{}
    let uid=identity.TCB_UUID
    let desktopDigest
    check(['sl2_','sl2test_'].includes(namespace),'未指定业务集合')
    // A desktop request must never inherit a previous invocation's WeChat identity.
    const {WX_OPENID:OPENID,WX_APPID:APPID}=identity
    if(Object.hasOwn(event,'desktopToken')||Object.hasOwn(event,'desktopRelease')){
      check(!uid&&!OPENID&&typeof event.desktopToken==='string'&&/^[a-f0-9]{64}$/.test(event.desktopToken)&&
        !['identity','adminAccess','approveDesktop'].includes(event.action),'请重新登录','LOGIN')
      desktopDigest=require('node:crypto').createHash('sha256').update(event.desktopToken).digest('hex')
      delete event.desktopToken
      uid='desktop'
    }else if(OPENID){
      check(APPID&&APPID===process.env.STALL_APPID,'管理员登录失效','LOGIN')
      uid='mp_'+require('../cloudfunctions/stallShowroom/service').userKey(namespace+':employee:'+OPENID).slice(0,28)
      if(event.action==='identity')return {ok:true,data:{id:uid}}
    }else{
      check(typeof uid==='string'&&!uid.startsWith('mp_')&&!uid.startsWith('wx_'),'管理员登录失效','LOGIN')
    }
    check(uid && identity.TCB_ISANONYMOUS_USER!=='true','管理员登录失效','LOGIN')
    if(event.action==='adminAccess'){
      try{
        await staffRequest(store,uid,{action:'session'})
        return {ok:true,data:true}
      }catch(err){
        if(err instanceof BusinessError&&err.code==='DENIED')return {ok:true,data:false}
        throw err
      }
    }
    if(event.action==='save'){
      const draft=event.draft
      for(const file of [...draft.waves.map(w=>w.hero),...draft.products.flatMap(p=>p.images),...draft.looks.flatMap(l=>l.photos)])
        checkPath(file,event.brand)
    }
    let data=await staffRequest(store,uid,event,Date.now(),desktopDigest)
    if(event.action==='images'){
      check(Array.isArray(event.files)&&event.files.length<=50,'图片数量过多')
      for(const file of event.files)checkPath(file,event.brand)
      const {fileList}=await wx.getTempFileURL({fileList:event.files.map(fileID=>({fileID,maxAge:600}))})
      data=Object.fromEntries(fileList.filter(i=>i.tempFileURL?.startsWith('https://')).map(i=>[i.fileID,i.tempFileURL]))
    }
    return {ok:true,data}
  }catch(e){
    if(e instanceof BusinessError)return {ok:false,code:e.code,message:e.message}
    console.error('staff operation error',e.errCode||'INTERNAL')
    return {ok:false,code:'RETRY',message:'操作失败，请稍后重试'}
  }
}
