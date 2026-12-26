'use strict'

const brands = ['WELOVER', 'APECTA']
const day = 86400000
const policies = ['ask', 'open', 'closed']
class BusinessError extends Error {
  constructor(code, message) { super(message); this.code = code }
}
function check(ok, message, code='INVALID') {
  if (!ok) throw new BusinessError(code, message)
}
// Read inside each business transaction so a maintenance change conflicts with in-flight writes.
async function checkMaintenance(transaction,namespace,scope){
  const {data}=await transaction.collection(namespace+'staff').doc('maintenance').get()
  check(data==null||data.value?.paused===false,'展厅维护中，请稍后重试','MAINTENANCE')
  const showroomPaused=data!=null&&Object.hasOwn(data.value,'showroomPaused')&&data.value.showroomPaused!==false
  if(scope==='showroom')check(!showroomPaused,'展厅维护中，请稍后重试','MAINTENANCE')
  return {showroomPaused}
}
function week(time) {
  // 中国时间，1970-01-01 为周四
  return Math.floor((time + 8*3600000 + 3*day) / (7*day))
}
function unique(rows, field) {
  const keys = rows.map(r => r[field])
  check(keys.every(v => typeof v === 'string' && !Object.hasOwn(Object.prototype,v) &&
    /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(v)), '标识格式错误')
  check(new Set(keys).size === keys.length, '重复的 ' + field)
}
function publication(brand, draft, previous, now) {
  check(brands.includes(brand) && draft.brand === brand, '品牌不符')
  const {products, looks, waves, current} = draft
  unique(products, 'sku')
  unique(looks,'id')
  unique(waves,'id')
  unique(products.flatMap(p => p.variants), 'id')
  check(waves.some(w => w.id === current), '请选择当前波段')
  const prior = previous || {first:{}, lookFirst:{}, specs:{}}
  const first = {...prior.first}, lookFirst = {...prior.lookFirst}, specs = {...prior.specs}
  const slots = new Set()
  for (const w of waves) {
    check(w.season && [1,2,3].includes(w.number) && w.hero, '请补全波段封面及季节')
    const key = w.season + ':' + w.number
    check(!slots.has(key), '同季波段重复')
    slots.add(key)
  }
  for (const p of products) {
    check(p.brand === brand && waves.some(w=>w.id === p.wave), '商品品牌或波段不符')
    check(p.category && p.name && Number.isSafeInteger(p.priceFen) && p.priceFen>0, '商品信息或价格错误')
    check(!Array.isArray(p.images)||p.images.length<=24, p.sku+' 每款最多 24 张原图')
    check(Array.isArray(p.images)&&p.images.length&&p.images.every(i=>typeof i==='string'&&i.length)&&p.variants.length, '缺少商品图或规格')
    check(policies.includes(p.policy || 'ask'), '预订设置错误')
    const pairs = new Set()
    for (const v of p.variants) {
      check(v.color && v.size && /^#[0-9a-f]{6}$/i.test(v.hex), '颜色或尺码错误')
      check(policies.includes(v.policy || p.colors?.[v.color] || p.policy || 'ask'), '规格预订设置错误')
      const pair = JSON.stringify([p.sku, v.color, v.size])
      check(!pairs.has(pair) && (!Object.hasOwn(specs,v.id) || specs[v.id]===pair), '规格重复或标识已被占用')
      pairs.add(pair)
      specs[v.id] = pair
    }
    if (!Object.hasOwn(first,p.sku)) first[p.sku] = now
  }
  const covered = new Set()
  for (const look of looks) {
    check(Array.isArray(look.photos)&&[1,2,3].includes(look.photos.length)&&look.photos.every(f=>typeof f==='string'&&f.length)&&
      Array.isArray(look.skus)&&look.skus.length && new Set(look.skus).size===look.skus.length,'穿搭缺图或关联款不正确')
    for (const sku of look.skus) {
      check(products.some(p=>p.sku===sku) && waves.some(w=>w.id===look.wave),'穿搭包含其他品牌或未上架商品')
      covered.add(look.wave+':'+sku)
    }
    if (!Object.hasOwn(lookFirst,look.id)) lookFirst[look.id]=now
  }
  const singles = products.filter(p=>!covered.has(p.wave+':'+p.sku)).map(p=>p.sku)
  const result = {brand,current,waves,first,lookFirst,specs,singles,
    products:products.map(p=>({...p,first:first[p.sku]})).sort((a,b)=>b.first-a.first),
    looks:looks.map(l=>({...l,first:lookFirst[l.id]})).sort((a,b)=>b.first-a.first)}
  check(Buffer.byteLength(JSON.stringify(result)) < 800000, '发布内容过大，请拆分后再发布')
  return result
}

function inventory(catalog, snapshot, previous, now) {
  check(snapshot.brand===catalog.brand && Number.isSafeInteger(snapshot.at) && snapshot.at<=now, '来源品牌或时间错误')
  check(!previous?.at || snapshot.at>previous.at, '重复或过时的快照')
  const available = {}, shipments = {}
  unique(snapshot.stock,'id')
  for (const row of snapshot.stock) {
    check(catalog.products.some(p=>p.sku===row.sku && p.variants.some(v=>v.id===row.id)), '未知款色码')
    check(Number.isSafeInteger(row.available) && row.available>=0, '可用现货无效')
    available[row.id]=row.available
  }
  unique(snapshot.shipments,'sku')
  for (const row of snapshot.shipments) {
    check(catalog.products.some(p=>p.sku===row.sku) && Number.isSafeInteger(row.count) && row.count>=0,'实际出货无效')
    shipments[row.sku]=row.count
  }
  return {at:snapshot.at,available,shipments}
}

function stockState(stock,now){
  if(stock?.failed)return 'failed'
  if(!stock?.at)return 'missing'
  if(stock.at>now||now-stock.at>2*day)return 'expired'
  return 'ready'
}
function supply(product, variant, stock, now, qty=0) {
  const policy=variant.policy || product.colors?.[variant.color] || product.policy || 'ask'
  const valid=stockState(stock,now)==='ready'
  const count=valid && Object.hasOwn(stock.available,variant.id) ? stock.available[variant.id] : null
  if (count===null) return {count, status:'需档口确认', warning:qty?'库存待核，请微信确认':''}
  const gap=Math.max(qty-count,0)
  const blocked=policy==='closed' && (count===0 || gap>0)
  const status=count ? (count<=(product.low??3)?'少量现货':'现货') :
    blocked?'已售罄':policy==='open'?'可预订':'需档口确认'
  const warning=gap ? (blocked?'超出部分无法预订，请调整数量或联系档口':'预计 '+gap+' 件需预订，能否接单请微信确认') : ''
  return {count,gap,blocked,status,warning,closed:policy==='closed'}
}

function display(catalog, stock, now) {
  const products=catalog.products.map(p=>({
    sku:p.sku,name:p.name,priceFen:p.priceFen,category:p.category,first:p.first,
    wave:p.wave,images:p.images,...(Number.isInteger(p.colorIndex)&&p.colorIndex>=0&&p.colorIndex<p.images.length?{colorIndex:p.colorIndex}:{}),selling:p.selling || '',
    variants:p.variants.map(v=>({id:v.id,color:v.color,size:v.size,hex:v.hex,...supply(p,v,stock,now)}))
  }))
  const freshness=stockState(stock,now)
  const sales=freshness==='ready' && week(stock.at)===week(now) ? stock.shipments : {}
  const hot=products.map(p=>p.sku).filter(k=>Object.hasOwn(sales,k) && sales[k]>0)
    .sort((a,b)=>sales[b]-sales[a] || a.localeCompare(b))
  const waves=catalog.waves.map(({id,season,number,hero})=>({id,season,number,hero}))
  const looks=catalog.looks.map(({id,wave,skus,photos,scene,first})=>({id,wave,skus,photos,scene:!!scene,first}))
  return {products,hot,brand:catalog.brand,current:catalog.current,waves,looks,currentWeek:week(now),
    singles:catalog.singles,synced:stock?.at??null,freshness,
    fresh:products.filter(p=>week(p.first)===week(now)).map(p=>p.sku),
    recent:catalog.looks.filter(l=>week(l.first)===week(now)).map(l=>l.id)}
}

function updateCart(cart, changes, catalog, stock, now) {
  check(Array.isArray(changes) && changes.length, '请填写数量')
  unique(changes,'id')
  const entries = new Map(cart.map(x=>[x.id,x]))
  for (const {id,qty,look} of changes) {
    check(Number.isSafeInteger(qty) && qty>=0 && qty<=9999, '数量应为 0 到 9999 的整数')
    if (!qty) { entries.delete(id); continue }
    const p=catalog.products.find(p=>p.variants.some(v=>v.id===id))
    check(p,'商品已下架或规格已变更')
    check(!look || catalog.looks.some(l=>l.id===look && l.skus.includes(p.sku)), '穿搭关联错误')
    const v=p.variants.find(v=>v.id===id)
    const state=supply(p,v,stock,now,qty)
    check(!state.blocked,state.warning)
    entries.set(id,{id,qty,look:look||'',...(look?{lookWeek:week(now)}:{}),sku:p.sku,color:v.color,size:v.size,hex:v.hex,image:p.images[0]})
  }
  return [...entries.values()]
}
function review(cart,catalog,stock,now) {
  // Selection attribution is internal and must not affect receipt identity.
  return cart.map(({lookWeek,...line})=>{
    const p=catalog.products.find(p=>p.sku===line.sku)
    const v=p?.variants.find(v=>v.id===line.id)
    const state=v?supply(p,v,stock,now,line.qty):{blocked:true,warning:'规格已下架，请移除'}
    return {...line,...state}
  })
}
function report(cart,catalog,stock,now) {
  const rows=review(cart,catalog,stock,now)
  check(rows.length,'请先选款')
  for (const row of rows) check(!row.blocked,row.sku+' '+row.color+' '+row.size+' '+row.warning,'RECHECK')
  const messages=rows.filter(r=>r.warning).map(r=>[r.sku,r.color,r.size,'需求 '+r.qty+' 件，'+r.warning].join(' '))
  return {brand:catalog.brand,created:now,
    rows:rows.map(({id,sku,image,color,hex,size,qty,look})=>({id,sku,image,color,hex,size,qty,look})),
    confirmation:messages.length?[catalog.brand+' 请核实库存与预订',...messages].join('\n'):''}
}
module.exports={BusinessError,check,checkMaintenance,brands,week,publication,inventory,stockState,supply,display,updateCart,review,report}
