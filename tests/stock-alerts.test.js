const test=require('node:test')
const assert=require('node:assert/strict')
const {memory,brand,now}=require('./fixture')
const {staffRequest}=require('../operations/actions')
function setup(){
  const store=memory()
  store.put('staff','admin',{uid:'owner',active:true})
  store.put('staff','sync',{uid:'machine',active:true})
  const fill=(name,at,extra={})=>{
    const available={}
    for(const p of store.get('catalog',name).products)for(const v of p.variants)available[v.id]=0
    store.put('stock',name,{at,available,...extra})
  }
  for(const name of [brand,'APECTA'])fill(name,now)
  const read=(time=now,action='session',uid='owner')=>staffRequest(store,uid,{brand,action,stockAlerts:true},time)
  return {store,fill,read}
}
test('昨日库存早七点起提醒，正常零库存不告警，回补后消失',async()=>{
  const {fill,read}=setup()
  const seven=now+21*3600000
  assert.deepEqual((await read(seven-1)).alerts,[])
  assert.equal((await read(seven)).alerts.filter(t=>t.includes('今天')).length,2)
  fill(brand,seven)
  assert.match((await read(seven)).alerts.join(' '),/批次/)
  fill('APECTA',seven)
  assert.deepEqual((await read(seven,'stockStatus')).alerts,[])
})
test('双品牌失败、过期、缺数与待核可区分，不在会话返回商品详情或错误原文',async()=>{
  const {store,fill,read}=setup()
  fill(brand,now,{failed:true,reason:'private-debug-string'})
  fill('APECTA',now-49*3600000)
  const {alerts}=await read()
  assert.match(alerts.join(' '),/WELOVER.*校验失败/)
  assert.match(alerts.join(' '),/APECTA.*过期/)
  assert.doesNotMatch(JSON.stringify(alerts),/private-debug|priceFen|products/)
  store.put('stock',brand,null)
  fill('APECTA',now,{available:{}})
  const result=(await read()).alerts.join(' ')
  assert.match(result,/WELOVER.*尚未收到/)
  assert.match(result,/APECTA.*待核/)
  assert.equal((await read(now,'stockStatus','machine')).alerts,undefined)
  await assert.rejects(read(now,'session','other'),/权限不足/)
  assert.deepEqual(await staffRequest(store,'owner',{action:'session'},now),{roles:['edit','clients','sync']})
})

test('管理员返回库存页刷新提醒和明细，保留待核筛选，撤销后全部清空',async()=>{
  let page
  global.Page=p=>{page=p}
  require('../miniprogram/pages/staff/index')
  delete global.Page
  page.setData=patch=>Object.assign(page.data,patch)
  const {menus}=require('../miniprogram/pages/staff/model')
  const roles=['edit','clients','sync']
  Object.assign(page.data,{state:'ready',id:'owner',page:'库存核对',health:{},menu:menus(roles),
    covered:true,stockDetail:'old',pendingOnly:true,rows:[{sku:'old'}]})
  page.call=async(action,params)=>{
    if(action==='identity')return {id:'owner'}
    if(action==='session')return {roles}
    assert.equal(action,'stockStatus')
    assert.equal(params.stockAlerts,true)
    return {products:[{sku:'new',pending:1},{sku:'known',pending:0}],at:now,
      alerts:['APECTA · 尚未收到库存'],message:'部分色码待核'}
  }
  await page.resume()
  assert.equal(page.data.covered,false)
  assert.deepEqual(page.data.rows,[{sku:'new',pending:1}])
  assert.equal(page.data.stockDetail,null)
  assert.equal(page.data.alerts.length,1)
  page.call=async()=>{throw Object.assign(Error('denied'),{code:'DENIED'})}
  await page.resume()
  assert.deepEqual(page.data.alerts,[])
  assert.deepEqual(page.data.rows,[])
})
