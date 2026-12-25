const test=require('node:test')
const assert=require('node:assert/strict')
const {product,parseBatch,specs,menus,replace}=require('../miniprogram/pages/staff/model')
const {memory,draft,brand,now}=require('./fixture')
const {staffRequest}=require('../operations/actions')
test('后台回到前台先遮挡资料，断网不展示，撤销绑定后清空管理数据',async()=>{
  let page
  global.Page=config=>{page=config}
  require('../miniprogram/pages/staff/index')
  page.setData=patch=>Object.assign(page.data,patch)
  page.data.files=['detail','main','bottom']
  page.movePhoto({currentTarget:{dataset:{index:1}}})
  assert.deepEqual(page.data.files,['main','detail','bottom'])
  Object.assign(page.data,{state:'ready',id:'mp_demo',contactPhone:'13800000000',customer:{id:'example'},draft:{products:[]},rows:[{}]})
  page.values={sku:'123'}
  page.stock=[{}]
  page.onHide()
  assert.ok(page.data.covered)
  assert.equal(page.data.contactPhone,'')
  page.hidden=false
  page.call=async()=>{throw Error('offline')}
  await page.resume()
  assert.ok(page.data.covered&&page.data.recheckFailed)
  page.call=async action=>{
    if(action==='identity')return {id:'mp_demo'}
    throw Object.assign(Error('管理员已停用'),{code:'DENIED'})
  }
  await page.resume()
  assert.equal(page.data.state,'locked')
  for(const key of ['contactPhone','draft','customer','code'])assert.ok(!page.data[key])
  assert.deepEqual(page.data.rows,[])
  assert.ok(!page.values&&!page.stock.length)
  delete global.Page
})
test('微信工作台隔离权限要求截止时间，防止客户端伪造并防止旧稿覆盖',async()=>{
  const store=memory()
  store.temporary=true
  const uid='mp_demo'
  const run=(action,params={})=>staffRequest(store,uid,{action,brand,...params},now)
  await assert.rejects(run('session',{uid:'admin',roles:['edit']}),/权限不足/)
  store.put('staff','admin',{uid:uid,active:true})
  await assert.rejects(run('draft'),/过期/)
  store.put('staff','admin',{uid:uid,active:true,expires:now+10})
  assert.deepEqual(menus((await run('session')).roles),['商品','波段','搭配','预览发布','历史版本','客户','回访','库存核对'])
  assert.deepEqual((await run('customers')).rows,[])
  assert.equal(new Set(await run('allocate',{count:100})).size,100)
  await assert.rejects(run('allocate',{count:301}),/最多/)
  const edits=await Promise.allSettled([run('save',{version:0,draft:draft()}),run('save',{version:0,draft:draft()})])
  assert.equal(edits.filter(x=>x.status==='fulfilled').length,1)
  assert.equal(edits.find(x=>x.status==='rejected').reason.code,'CONFLICT')
})
test('工作台商品编辑保留旧色码编号，新颜色不沿用旧库存，批量录款与网页同规则',()=>{
  const d=draft(),p=d.products[0]
  const values={...p,price:'128',selling:'',specs:specs(p)}
  const same=product(d,p,values,p.images,'seed')
  assert.deepEqual(same.variants.map(v=>v.id),p.variants.map(v=>v.id))
  const changed=product(d,p,{...values,specs:'米白 #ede5d8 S,M,L\n白 #ffffff M'},p.images,'seed')
  assert.equal(changed.variants[1].id,p.variants[1].id)
  assert.equal(changed.variants[3].id,'seed_1')
  assert.throws(()=>product(d,p,{...values,specs:'米白 #ede5d8 S,S'},p.images,'seed'),/重复/)
  replace(d.products,'sku',changed)
  assert.equal(d.products.length,4)
  const data=parseBatch(d,'W8\t衣\t针织\t100\t米白\t#eeeeee\tM,L',[{name:'W8@1.png',size:22}],p.wave,'group')
  assert.deepEqual(data[0].product.variants.map(v=>v.id),['group_1','group_2'])
})
