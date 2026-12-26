'use strict'
const {createHash, randomBytes} = require('node:crypto')
const {check,brands,display,updateCart,review,report} = require('./domain')
const {record,retained,expiredProfile}=require('./activity')
function hash(text) { return createHash('sha256').update(text).digest('hex').slice(0,32) }
const inviteKey = code => hash('invite:'+code)
const userKey = id => hash('wx:'+id)
const selectionKey = (customer,brand) => hash(customer+':'+brand)
const brandKey = (id,brand) => selectionKey(userKey(id),brand)
function profile(event) {
  const {surname,city,phone,kind,consent}=event
  check(consent===true,'请先阅读并同意信息使用说明')
  return validateProfile({surname,city,phone,kind})
}
function validateProfile({surname,city,phone,kind}){
  check([surname,city,phone].every(s=>typeof s==='string' && s.trim().length),'请填写完整资料')
  check(surname.length<=15 && city.length<=60 && /^1[3-9]\d{9}$/.test(phone) &&
    ['实体店','二级批发商'].includes(kind),'请核对客户资料')
  return {surname:surname.trim(),city:city.trim(),phone,kind}
}
async function handle(store,identity,event,now) {
  try{
    return await transact(store,identity,event,now)
  }catch(err){
    // A competing registration may have committed while this transaction was reading.
    if(event?.action!=='register'||String(err?.errCode??err?.code)!=='-501001'||
       !/conflict/i.test(String(err?.message)))throw err
    await new Promise(resolve=>setTimeout(resolve,120))
    return transact(store,identity,event,now)
  }
}
async function transact(store,identity,event,now=Date.now()) {
  check(identity && typeof identity==='string','请在微信内进入','LOGIN')
  const user=userKey(identity)
  const {action,brand}=event
  return store.transaction(async tx=>{
    const customer=await tx.get('customers',user)
    check(!customer || customer.active===true,'访问权限已撤销，请联系档口','REVOKED')
    check(!customer || !expiredProfile(customer,now),'资料已到期，请联系档口重新确认','REVOKED')
    if (action==='session') return {registered:!!customer,...(store.temporary?{sandbox:true}:{})}
    if (action==='register') {
      if (customer) return {registered:true}
      const info=profile(store.temporary?{...store.testProfile,consent:event.consent}:event)
      check(typeof event.code==='string' && /^[a-z0-9]{12}$/i.test(event.code),'邀请码无效或已使用')
      const key=inviteKey(event.code.toUpperCase())
      const invite=await tx.get('invites',key)
      check(invite?.enabled && !invite.owner && (invite.expires===undefined ||
        (Number.isSafeInteger(invite.expires)&&invite.expires>now)),'邀请码无效或已使用，请联系档口重新获取')
      check(!store.temporary||invite.test===true,'请使用测试邀请码')
      await tx.put('invites',key,{...invite,owner:user,used:now})
      await tx.put('customers',user,{...info,active:true,joined:now,notice:store.temporary?'test-v2':'v3',
        ...(!store.temporary?{lastVisit:now}:{}),test:!!invite.test})
      return {registered:true}
    }
    check(customer,'请先填写邀请码','LOGIN')
    check(brands.includes(brand),'品牌不正确')
    const key=brandKey(identity,brand)
    const activity={key,customer:user,brand,now,test:customer.test}
    // Only successful, deliberate actions extend the shared account. A failed transaction rolls back.
    async function touch(){
      if(!store.temporary&&!customer.test&&(customer.lastVisit??0)<now)
        await tx.put('customers',user,{...customer,lastVisit:now})
    }
    if((action==='browse'&&event.passive!==true)||['view','favorite','select','report','receipt','history'].includes(action))await touch()
    if(action==='history') {
      const index=await tx.get('history',key)
      return (index?.entries||[]).filter(entry=>retained(entry.created,now))
    }
    if(action==='receipt') {
      check(typeof event.id==='string' && /^[a-f0-9]{32}$/.test(event.id),'报单号无效')
      const saved=await tx.get('reports',event.id)
      check(saved && saved.owner===key && saved.data.brand===brand && retained(saved.data.created,now),'找不到报单或已到期')
      return saved.data
    }
    const catalog=await tx.get('catalog',brand)
    check(catalog?.brand===brand,'该品牌暂未发布内容','EMPTY')
    if(action==='gallery'){
      const skus=event.skus
      check(Array.isArray(skus)&&skus.length>0&&skus.length<=5&&skus.every(k=>typeof k==='string'&&k.length<=40),'请选择 1 到 5 款')
      const products=catalog.products.filter(p=>skus.includes(p.sku)).map(p=>({
        sku:p.sku,images:p.images.slice(),
        colorIndex:Number.isInteger(p.colorIndex)&&p.colorIndex>=0&&p.colorIndex<p.images.length?p.colorIndex:null
      }))
      if(event.view===true&&skus.length===1&&products.length){
        await touch()
        await record(tx,activity,{action:'view',kind:'item',id:skus[0]})
      }
      return products
    }
    const stock=await tx.get('stock',brand)
    const state=await tx.get('selections',key) || {cart:[],likes:[]}
    if(action==='browse') {
      if(event.passive!==true)await record(tx,activity,event)
      const page=display(catalog,stock,now)
      if(event.coversOnly===true)for(const p of page.products){
        p.imageCount=p.images.length
        p.images=p.images.slice(0,1)
      }
      return {...page,cart:review(state.cart,catalog,stock,now),likes:state.likes}
    }
    if(action==='favorite' || action==='view') {
      const {kind,id}=event
      check((kind==='item' && catalog.products.some(p=>p.sku===id)) ||
        (kind==='look' && catalog.looks.some(l=>l.id===id)), '内容不存在')
      if(action==='view') {
        await record(tx,activity,event)
        return {ok:true}
      }
      check(typeof event.on==='boolean','请选择收藏状态')
      state.likes=state.likes.filter(x=>x.kind!==kind||x.id!==id)
      if(event.on)state.likes.unshift({kind,id,at:now})
      await record(tx,activity,event)
      await tx.put('selections',key,{...state,customer:user,brand})
      return state.likes
    }
    if(action==='select') {
      state.cart=updateCart(state.cart,event.changes,catalog,stock,now)
      await record(tx,activity,event,state.cart,catalog)
      await tx.put('selections',key,{...state,customer:user,brand})
      return review(state.cart,catalog,stock,now)
    }
    if(action==='report') {
      const data=report(state.cart,catalog,stock,now)
      const index=await tx.get('history',key) || {entries:[]}
      // Recheck stock first. A retry may safely reuse an identical recent report.
      const digest=hash(JSON.stringify([data.rows,data.confirmation]))
      const last=index.entries[0]
      if(last?.digest===digest&&now>=last.created&&now-last.created<60000){
        return {...data,created:last.created,id:last.id}
      }
      const id=randomBytes(16).toString('hex')
      index.entries.unshift({id,created:now,digest,count:data.rows.reduce((sum,r)=>sum+r.qty,0)})
      await record(tx,activity,event)
      await tx.put('reports',id,{owner:key,data})
      await tx.put('history',key,index)
      return {...data,id}
    }
    check(false,'未支持的操作')
  })
}
module.exports={handle,validateProfile,userKey,brandKey,inviteKey,selectionKey}
