'use strict'
const {randomBytes}=require('node:crypto')
const {check,publication,display,brands}=require('../cloudfunctions/stallShowroom/domain')
const {inviteKey,selectionKey,validateProfile}=require('../cloudfunctions/stallShowroom/service')
const {mapping,batch,validateSnapshot,status}=require('./sync')
const {summarize,recentEvents,expiredProfile}=require('../cloudfunctions/stallShowroom/activity')

const roles={
  edit:['draft','save','shelf','preview','publish','revisions','restore','images','allocate'],
  clients:['invite','invites','cancelInvite','revoke','customer','correctCustomer','contact','customers','insights'],
  sync:['stock','failure','mapping','checkBatch','batch','batchFailure','stockStatus']
}
const newId=()=>randomBytes(16).toString('hex')

// Only the active assortment participates in inventory, images, reports and first-release dates.
function visibleDraft(draft){
  const hidden=draft.products.filter(p=>p.offline===true)
  const ids=new Set(hidden.map(p=>p.sku))
  const products=draft.products.filter(p=>!ids.has(p.sku))
  const held=[],looks=[]
  for(const look of draft.looks)(look.skus.some(s=>ids.has(s))?held:looks).push(look)
  return {active:{...draft,products,looks},shelved:{products:hidden,looks:held}}
}

// Only the owner dashboard asks for this summary. Customer freshness rules stay unchanged.
async function stockAlerts(tx,now,known){
  const alerts=[],times=[]
  if(tx.showroomPaused)alerts.push('客户展厅已暂停，两个品牌均不可访问。后台仍可修稿。')
  const hour=3600000
  const midnight=Math.floor((now+8*hour)/(24*hour))*24*hour-8*hour
  for(const name of brands){
    const catalog=known?.brand===name?known.catalog:await tx.get('catalog',name)
    if(!catalog?.products?.length)continue
    const report=known?.brand===name?known.report:status(catalog,await tx.get('stock',name),now)
    const {at,state,message,pending}=report
    if(state!=='ready'){
      alerts.push(name+' · '+message)
      continue
    }
    times.push(at)
    const issues=[]
    if(now>=midnight+7*hour&&at<midnight)issues.push('今天尚未更新，请检查采集和同步')
    if(pending)issues.push(pending+' 个规格待核')
    if(issues.length)alerts.push(name+' · '+issues.join('，'))
  }
  if(new Set(times).size>1)alerts.push('两个品牌的库存批次不同，请核对同步时间')
  return alerts
}

async function staffRequest(store,uid,event,now=Date.now(),desktopDigest){
  check(typeof uid==='string' && uid.length>0,'请先验证管理员身份','LOGIN')
  const {brand,action}=event
  return store.transaction(async tx=>{
    // Only this fixed document can grant interactive access. Legacy per-user rows never grant it.
    const admin=await tx.get('staff','admin')
    const release=store.desktopRelease
    if(release!=null&&(desktopDigest||action==='approveDesktop')&&action!=='closeDesktop'){
      const control=await tx.get('staff','maintenance')
      check(/^rc-[a-zA-Z0-9_-]{6}$/.test(release)&&control?.paused===false&&control.desktopRelease===release,
        '电脑后台版本未开放，请联系店主','MAINTENANCE')
      if(desktopDigest)check(event.desktopRelease===release,'电脑工作台版本已更新，请重新打开','LOGIN')
    }
    if(desktopDigest){
      const device=await tx.get('staff','desktop')
      if(release!=null&&action!=='closeDesktop')check(device?.release===release,'请重新配对','LOGIN')
      check(device?.uid===admin?.uid&&device?.digest===desktopDigest&&Number.isSafeInteger(device.expires)&&device.expires>now&&
        admin?.uid?.startsWith('mp_')&&device.bindingExpiry===(admin.expires??null),'电脑登录已失效','LOGIN')
      uid=admin.uid
    }
    const owner=admin?.uid===uid
    const machine=!owner&&!uid.startsWith('mp_')&&!uid.startsWith('wx_')&&
      ['syncSession','mapping','checkBatch','batch','batchFailure','stock','failure','stockStatus'].includes(action)
    const binding=owner?admin:machine?await tx.get('staff','sync'):null
    check(binding?.active===true&&binding.uid===uid,'权限不足，仅限已绑定的管理员','DENIED')
    if(store.temporary||Object.hasOwn(binding,'expires'))
      check(Number.isSafeInteger(binding.expires)&&binding.expires>now,'授权已过期','DENIED')
    if(action==='approveDesktop'||action==='closeDesktop'){
      check(owner&&uid.startsWith('mp_')&&(!desktopDigest||action==='closeDesktop'),'请使用店主微信确认','DENIED')
      if(action==='closeDesktop'){
        await tx.put('staff','desktop',{expires:0})
        await tx.put('staff','desktopPending',{expires:0})
        return {closed:true}
      }
      const pending=await tx.get('staff','desktopPending')
      if(release!=null)check(pending?.release===release,'请使用当前电脑工作台重新配对','LOGIN')
      check(typeof event.code==='string'&&/^\d{8}$/.test(event.code)&&pending?.code===event.code&&
        Number.isSafeInteger(pending.expires)&&pending.expires>now&&pending.expires<=now+180000&&
        /^[a-f0-9]{64}$/.test(pending.digest),'配对码无效或已过期')
      const expires=Math.min(now+8*3600000,admin.expires??Infinity)
      await tx.put('staff','desktopPending',{expires:0})
      await tx.put('staff','desktop',{digest:pending.digest,uid,expires,bindingExpiry:admin.expires??null,release:release??null})
      return {expires}
    }
    if(machine&&(Object.hasOwn(store,'environment')||event.destination!==undefined)){
      const stage=store.temporary?'isolated':'production'
      check(event.destination===stage&&!!store.environment&&event.environment===store.environment,'同步环境不匹配','DENIED')
    }
    if(action==='syncSession'&&machine)return {roles:['sync'],destination:store.temporary?'isolated':'production',
      environment:store.environment}
    if(action==='session'&&owner){
      const session={roles:['edit','clients','sync']}
      if(event.stockAlerts===true)session.alerts=await stockAlerts(tx,now)
      return session
    }
    check((owner?Object.values(roles):[roles.sync]).some(actions=>actions.includes(action)), '权限不足','DENIED')
    const log=(target,extra={})=>tx.put('audit',newId(),{uid,action,target,at:now,...extra})
    if(action==='batch'||action==='checkBatch'||action==='batchFailure')return batch(tx,event,now,uid)
    if(action==='customers'){
      const offset=event.offset??0
      check(Number.isSafeInteger(offset)&&offset>=0,'页码无效')
      const rows=await store.list('customers',{},'joined',offset,51)
      return {more:rows.length>50,rows:rows.slice(0,50).filter(({value})=>!expiredProfile(value,now)).map(({id,value:c})=>({
        id,city:c.city,surname:c.surname,kind:c.kind,joined:c.joined,active:c.active,phone:c.phone.slice(-4)
      }))}
    }
    if(action==='invite'){
      const code=randomBytes(6).toString('hex').toUpperCase()
      const key=inviteKey(code)
      const review=!store.temporary&&event.review===true
      const test=review||!!store.temporary||event.test===true
      const expires=now+(test&&!review?30*60000:7*86400000)
      check(!await tx.get('invites',key),'请重新生成')
      await tx.put('invites',key,{enabled:true,created:now,test,...(review?{review:true}:{}),expires,tail:code.slice(-4)})
      await log(key)
      return {code,id:key,expires,test}
    }
    if(action==='invites'){
      const offset=event.offset??0
      check(Number.isSafeInteger(offset)&&offset>=0,'页码无效')
      const rows=await store.list('invites',{},'created',offset,51)
      return {more:rows.length>50,rows:rows.slice(0,50).map(({id,value:v})=>({
        ...(v.review?{review:true,reviewCustomer:v.owner||null}:{}),
        id,tail:v.tail||'未记录',test:!!v.test,created:v.created||null,expires:v.expires||null,
        state:v.owner?'已使用':!v.enabled?'已作废':v.expires&&v.expires<=now?'已过期':'未使用'
      }))}
    }
    if(action==='cancelInvite'){
      const {id}=event
      check(typeof id==='string'&&/^[a-f0-9]{32}$/.test(id),'编号无效')
      const invite=await tx.get('invites',id)
      check(invite,'邀请码不存在')
      check(!invite.owner,'已经使用，请在客户管理中核对并撤销准入')
      check(invite.enabled&&(!invite.expires||invite.expires>now),'该码已失效')
      await tx.put('invites',id,{...invite,enabled:false,cancelled:now})
      await log(id)
      return {cancelled:true}
    }
    if(action==='customer'||action==='correctCustomer'||action==='revoke'||action==='contact'){
      const id=event.customer
      check(typeof id==='string' && /^[0-9a-f]{32}$/.test(id),'无效客户')
      const customer=await tx.get('customers',id)
      check(customer,'未找到客户')
      check(action==='revoke'||!expiredProfile(customer,now),'客户资料已到期')
      const profileVersion=customer.profileVersion??0
      if(action==='correctCustomer'){
        check(!store.temporary,'隔离环境不保存客户更正资料')
        check(customer.active===true,'客户已撤权，不能更正资料')
        check(event.confirm===true,'请先确认客户的更正请求')
        check(Number.isSafeInteger(event.version)&&event.version===profileVersion,'客户资料已有变化，请刷新后核对')
        const patch=event.patch
        check(patch&&typeof patch==='object'&&!Array.isArray(patch),'请填写更正内容')
        const keys=Object.keys(patch)
        check(keys.length&&keys.every(k=>['city','phone','surname','kind'].includes(k)),'仅可更正客户登记资料')
        const info=validateProfile({...customer,...patch})
        const fields=keys.filter(k=>info[k]!==customer[k])
        if(!fields.length)return {changed:false}
        const next={...customer,profileVersion:profileVersion+1}
        for(const key of fields)next[key]=info[key]
        await tx.put('customers',id,next)
        await log(id,{fields})
        return {changed:true}
      }
      if(action==='contact'){
        check(customer.active,'客户已撤权，不再显示手机号')
        await log(id)
        return {phone:customer.phone}
      }
      if(action==='revoke'){
        await tx.put('customers',id,{...customer,active:false})
        await log(id)
        return {active:false}
      }
      const activity=[]
      for(const name of brands){
        const key=selectionKey(id,name)
        const visits=await tx.get('visits',key)
        const selections=await tx.get('selections',key)
        activity.push({brand:name,events:recentEvents(visits?.events,now),likes:selections?.likes||[]})
      }
      const {city,surname,kind,active,joined}=customer
      return {city,surname,kind,active,joined,profileVersion,canCorrect:!store.temporary&&active===true,phone:'*******'+customer.phone.slice(-4),activity}
    }
    check(brands.includes(brand),'请选择品牌')
    if(action==='insights'){
      const offset=event.offset??0
      check(Number.isSafeInteger(offset)&&offset>=0,'页码无效')
      const {after}=event
      check(after===undefined||(typeof after==='string'&&/^[a-f0-9]{32}$/.test(after)),'统计翻页无效，请刷新')
      const rows=await store.list('visits',{'value.brand':brand},'customer',after?0:offset,100,after)
      const trend=Array.from({length:7},(_,i)=>summarize(rows,now-i*7*86400000))
      return {stats:trend[0],trend,more:rows.length===100,next:rows.length===100?rows[99].value.customer:null}
    }
    if(action==='images')return true
    if(action==='allocate'){
      const count=event.count??1
      check(Number.isInteger(count)&&count>=1&&count<=300,'一次最多分配 300 个编号')
      return Array.from({length:count},newId)
    }
    if(action==='revisions'){
      const rows=await store.list('revisions',{'value.catalog.brand':brand},'archived',0,20)
      return rows.map(({id,value})=>({id,archived:value.archived,count:value.catalog.products.length}))
    }
    const catalog=await tx.get('catalog',brand)
    if(action==='mapping'||action==='stockStatus'){
      check(catalog,'请先发布商品')
      const stock=await tx.get('stock',brand)
      if(action==='mapping')return mapping(catalog,stock)
      const report=status(catalog,stock,now)
      if(owner&&event.stockAlerts===true)report.alerts=await stockAlerts(tx,now,{brand,catalog,report})
      return report
    }
    if(action==='stock'||action==='failure'){
      const previous=await tx.get('stock',brand)
      if(action==='failure'){
        check(Number.isSafeInteger(event.at)&&event.at<=now&&event.at>Math.max(previous?.at||0,previous?.failedAt||0),'过时的失败通知')
        await tx.put('stock',brand,{...previous,failed:true,failedAt:event.at,reason:'MANUAL'})
        await log(brand,{status:'failed'})
        return {failed:true}
      }
      check(catalog,'请先发布商品')
      check(!previous?.recoveryAt,'恢复后请先同步两个品牌的完整数据')
      const snapshot=event.snapshot
      const next=validateSnapshot(catalog,snapshot,previous,snapshot?.at,now)
      check(next,'重复或过时的快照')
      await tx.put('stock',brand,next)
      await log(brand,{atSource:next.at,count:snapshot.stock.length})
      return {synced:next.at}
    }
    const saved=await tx.get('drafts',brand) || {version:0,draft:{brand,products:[],looks:[],waves:[],current:''}}
    if(action==='draft')return saved
    check(event.version===saved.version,'草稿已更新，请重新载入','CONFLICT')
    if(action==='save'||action==='restore'||action==='shelf'){
      let draft=event.draft
      if(action==='shelf'){
        const {skus,offline}=event
        check(Array.isArray(skus)&&skus.length&&typeof offline==='boolean','请选择需要调整的款号')
        const ids=new Set(skus)
        draft=saved.draft
        const selected=draft.products.filter(p=>ids.has(p.sku))
        check(ids.size===skus.length&&selected.length===ids.size&&selected.every(p=>!!p.offline!==offline),'请重新核对上下架款号')
        for(const p of selected){
          if(offline)p.offline=true
          else delete p.offline
        }
      }
      if(action==='restore'){
        check(/^[a-f0-9]{32}$/.test(event.id),'版本无效')
        const rev=await tx.get('revisions',event.id)
        check(rev?.catalog.brand===brand,'找不到历史版本')
        const {waves,products,current,looks,shelved}=rev.catalog
        draft={brand,waves,products:products.concat(shelved?.products||[]),current,looks:looks.concat(shelved?.looks||[])}
      }
      check(draft?.brand===brand && Buffer.byteLength(JSON.stringify(draft))<650000,'草稿品牌或大小错误')
      check(['products','looks','waves'].every(k=>Array.isArray(draft[k])),'草稿结构不完整')
      for(const product of draft.products){
        check(Array.isArray(product.images)&&product.images.length<=24,product.sku+' 每款最多 24 张原图')
      }
      const version=saved.version+1
      await tx.put('drafts',brand,{version,draft})
      await log(brand,{version,...(action==='shelf'?{offline:event.offline,skus:event.skus}:{})})
      return {version}
    }
    const {active,shelved}=visibleDraft(saved.draft)
    const ids=new Set(saved.draft.products.map(p=>p.sku))
    check(ids.size===saved.draft.products.length&&saved.draft.products.every(p=>p.brand===brand),'草稿中有重复款号或品牌不符')
    check(shelved.looks.every(l=>l.skus.every(s=>ids.has(s))),'已隐藏的搭配包含不存在的商品')
    const next=publication(brand,active,catalog,now)
    if(shelved.products.length){
      next.shelved=shelved
      check(Buffer.byteLength(JSON.stringify(next))<800000,'发布内容过大，请拆分后再发布')
    }
    const other=await tx.get('catalog',brands.find(b=>b!==brand))
    for(const p of next.products)check(!Object.hasOwn(other?.first||{},p.sku),'另一品牌已使用款号 '+p.sku)
    const stock=await tx.get('stock',brand)
    const preview=display(next,stock,now)
    if(action==='preview')return {...preview,offline:shelved.products.map(p=>p.sku),hiddenLooks:shelved.looks.length}
    check(action==='publish'&&event.confirm===true,'请确认发布')
    check(!!saved.version && saved.published!==saved.version,'此版本已发布')
    if(catalog)await tx.put('revisions',newId(),{catalog,archived:now})
    await tx.put('catalog',brand,next)
    await tx.put('drafts',brand,{...saved,published:saved.version})
    await log(brand,{version:saved.version})
    return {version:saved.version,products:next.products.length,singles:next.singles}
  })
}
module.exports={staffRequest}
