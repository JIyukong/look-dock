'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {memory,brand,now}=require('./fixture')
const {display}=require('../cloudfunctions/stallShowroom/domain')
const tap=(id,kind)=>({currentTarget:{dataset:{id,kind}}})
let config
global.Page=p=>{config=p}
require('../miniprogram/pages/showroom/index')
delete global.Page
function showroom(){
  const source={...display(memory().get('catalog',brand),null,now),likes:[],cart:[]}
  source.products[0].first-=7*86400000
  source.waves.push({id:'old',hero:'archive.jpg',season:'春夏',number:1})
  const page={...config,source,stack:[],data:{...structuredClone(config.data),stage:'ready'},
    request:async action=>action==='favorite'?[{kind:'item',id:'25195'}]:{},
    setData(patch,after){Object.assign(this.data,patch);after?.()}}
  page.present()
  return page
}
test('从选择的旧波段返回首页，主图、折页、场景和位置恢复',()=>{
  const page=showroom()
  page.scroll=325
  page.open(tap('波段画册'))
  page.wave(tap('old'))
  assert.equal(page.data.wave.hero,'archive.jpg')
  page.back()
  assert.equal(page.data.wave.id,page.source.current)
  assert.equal(page.data.fold[0].id,'look:look1')
  assert.equal(page.data.scenes.length,1)
  assert.equal(page.data.position,325)
})
test('首页刷新跟随新发布的当前波段，不沿用上一波主图',async()=>{
  const page=showroom()
  page.request=async()=>({...page.source,current:'old'})
  await page.renew(false,true)
  assert.equal(page.data.wave.hero,'archive.jpg')
  assert.deepEqual(page.data.scenes,[])
})
test('缺同步或新周尚未同步时不将未知出货误报为零',()=>{
  const page=showroom()
  assert.equal(page.data.hotEmpty,'本周出货数据待更新')
  Object.assign(page.source,{freshness:'ready',synced:now-7*86400000})
  page.present()
  assert.equal(page.data.hotEmpty,'本周出货数据待更新')
  page.source.synced=now
  page.present()
  assert.equal(page.data.hotEmpty,'暂无本周出货记录')
  page.source.freshness='failed'
  page.present()
  assert.equal(page.data.hotEmpty,'本周出货数据待更新')
})
test('报单被拒绝后原地重新核对售罄状态，不重复提交报单',async t=>{
  global.wx={showToast(){}}
  t.after(()=>{delete global.wx})
  const page=showroom(),calls=[]
  page.data.page='选款单'
  page.data.cart=[{id:'W0',qty:10,count:20}]
  page.request=async action=>{
    calls.push(action)
    if(action==='report')throw Object.assign(Error('售罄'),{code:'RECHECK'})
    return {...page.source,cart:[{id:'W0',qty:10,count:0,blocked:true}]}
  }
  await page.receipt(tap())
  assert.deepEqual(calls,['report','browse'])
  assert.equal(page.data.page,'选款单')
  assert.equal(page.data.cart[0].qty,10)
  assert.equal(page.data.cart[0].count,0)
  assert.ok(page.data.cart[0].blocked)
})
test('选款中下架不显示旧现货，不静默丢掉已填数量，确认取消后其他款可继续保存',async t=>{
  let message,posted
  global.wx={showToast:({title})=>{message=title}}
  t.after(()=>{delete global.wx})
  const page=showroom()
  const product=page.source.products.find(p=>p.sku==='W0')
  Object.assign(product.variants[0],{count:20,status:'现货'})
  page.present()
  page.choose({currentTarget:{dataset:{look:'look1'}}})
  for(const i of [0,1])page.inputQty({currentTarget:{dataset:{i,j:0}},detail:{value:'8'}})
  const next=structuredClone(page.source)
  next.products=next.products.filter(p=>p.sku!=='W0')
  next.looks[0].skus=['W1','W2']
  page.request=async(action,{changes})=>{
    if(action==='browse')return next
    posted=changes
    return changes
  }
  await page.renew(false,true)
  const line=page.data.items[0].variants[0]
  assert.equal(line.count,null)
  assert.equal(line.status,'已下架')
  assert.equal(line.qty,8)
  assert.ok(line.blocked&&line.pendingRemoval)
  await page.save()
  assert.equal(posted,undefined)
  assert.match(message,/取消/)
  page.discardChange(tap('W0'))
  await page.save()
  assert.deepEqual(posted,[{id:'W1',qty:8,look:'look1'}])
})
test('上周款进详情收藏后返回仍是上周，保留滚动位置和新收藏',async t=>{
  global.wx={showToast(){}}
  t.after(()=>{delete global.wx})
  const page=showroom()
  page.open(tap('本周上新'))
  page.week(tap(page.source.currentWeek-1))
  page.scroll=345
  await page.detail(tap('25195'))
  await page.favorite(tap('25195','item'))
  page.back()
  assert.equal(page.data.activeWeek,page.source.currentWeek-1)
  assert.equal(page.data.position,345)
  assert.deepEqual(page.data.fresh.map(p=>[p.sku,p.liked]),[['25195',true]])
})
