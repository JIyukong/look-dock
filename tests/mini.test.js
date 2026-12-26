const {test}=require('node:test')
const assert=require('node:assert/strict')
const {memory,form,now,brand}=require('./fixture')
const {handle}=require('../cloudfunctions/stallShowroom/service')
const render=require('../miniprogram/pages/showroom/report')

test('98 行保留单图，超长报单分页不漏行，跨页同款合计去重',async()=>{
  let labels=[],pages=[]
  const ctx=new Proxy({fillText:t=>labels.push(t)},{get:(obj,k)=>obj[k]||(()=>{})})
  const canvas={getContext:()=>ctx,createImage:()=>({width:100,height:120,set src(v){this.onload()}})}
  global.wx={canvasToTempFilePath:opts=>{
    pages.push({labels,width:opts.destWidth,height:opts.destHeight})
    labels=[]
    opts.success({tempFilePath:pages.length+'.png'})
  }}
  for(const n of [98,99,194,207,501]){
    pages=[]
    const rows=Array.from({length:n},(_,i)=>({image:'p.jpg',sku:'SKU'+Math.floor(i/9),color:'黑',hex:'#000000',size:'S'+i,qty:i+1}))
    const paths=await render.pages(canvas,{brand,rows})
    const count=n===98?1:Math.ceil(n/97)
    assert.equal(paths.length,count)
    assert.deepEqual(pages.flatMap(p=>p.labels.filter(t=>/^S\d+$/.test(t))),rows.map(r=>r.size))
    for(const [i,p] of pages.entries()){
      assert.ok(p.width===900&&p.height<=7800)
      assert.equal(p.labels[0],brand)
      if(count>1){
        assert.ok(p.labels.includes('第 '+(i+1)+' / '+count+' 页'))
        const slice=rows.slice(Math.floor(i*n/count),Math.floor((i+1)*n/count))
        assert.equal(p.labels[p.labels.indexOf('本页小计')+2],slice.reduce((s,r)=>s+r.qty,0)+' 件')
      }
    }
    assert.deepEqual(pages.at(-1).labels.slice(-3),[count>1?'整单合计':'合计',Math.ceil(n/9)+' 款',n*(n+1)/2+' 件'])
  }
})

test('小程序从进入、整套收藏、选款、报单到复选，切换品牌不混单',async()=>{
  let page,notice
  global.Page=config=>{page=config}
  const store=memory()
  global.getApp=()=>({ready:true})
  global.wx={showToast:({title})=>{notice=title},nextTick:()=>{},
    cloud:{callFunction:async({data})=>({result:{ok:true,data:await handle(store,'buyer',data,now)}})}}
  require('../miniprogram/pages/showroom/index')
  page.stack=[]
  page.setData=(data,cb)=>{Object.assign(page.data,data);if(cb)cb()}
  const tap=(id,args={})=>({currentTarget:{dataset:{id,...args}}})
  await page.start()
  assert.equal(page.data.stage,'invite')
  page.data.kind=form.kind
  for(const key of ['code','surname','city','phone'])page.registrationField({...tap(null,{key}),detail:{value:form[key]}})
  await page.register()
  assert.equal(page.data.stage,'invite')
  page.registrationField({...tap(null,{key:'agree'}),detail:{value:['yes']}})
  await page.register()
  assert.equal(page.registration,null)
  assert.equal(page.data.stage,'ready')
  assert.equal(page.data.album[0].no,'01')
  const savedLooks=page.source.looks
  page.source.looks=[]
  page.present()
  assert.ok(page.data.fold.length&&page.data.fold.every(i=>i.id.startsWith('item:')&&i.cover))
  assert.equal(page.data.scenes.length,0)
  page.source.looks=savedLooks
  page.present()
  page.choose(tap(null,{sku:'25195'}))
  assert.equal(page.data.items[0].variants.length,9)
  const step=(j,step)=>page.stepQty(tap(null,{i:0,j,step}))
  const type=(j,value)=>page.inputQty({...tap(null,{i:0,j}),detail:{value}})
  type(4,'1')
  await page.save()
  assert.deepEqual(page.data.cart.map(r=>[r.id,r.qty]),[['25195_1M',1]])
  step(0,1)
  step(0,-1)
  assert.deepEqual(page.editing,{})
  type(4,'2')
  step(4,1)
  step(4,-1)
  await page.save()
  assert.deepEqual(page.data.cart.map(r=>r.qty),[2])
  step(4,-1)
  step(4,-1)
  step(4,-1)
  await page.save()
  assert.deepEqual(page.data.cart,[])
  page.back()
  await page.favorite(tap('look1',{kind:'look'}))
  page.tab(tap('我的'))
  assert.equal(page.data.likedLooks[0].id,'look1')
  page.choose(tap(null,{look:'look1'}))
  page.onScroll({detail:{scrollTop:257}})
  for(let i=0;i<2;i++)page.inputQty({...tap(null,{i,j:0}),detail:{value:'2'}})
  await page.save()
  assert.equal(notice,'已选好')
  assert.equal(page.data.page,'搭配选款')
  assert.equal(page.scroll,257)
  assert.equal(page.data.cart.length,2)
  page.tab(tap('选款单'))
  await page.receipt(tap())
  assert.equal(page.data.report.rows.length,2)
  const attempts=[]
  global.wx.getSetting=({success})=>success({authSetting:{'scope.writePhotosAlbum':true}})
  global.wx.showLoading=global.wx.hideLoading=()=>{}
  global.wx.saveImageToPhotosAlbum=({filePath,success,fail})=>{
    attempts.push(filePath)
    if(attempts.length===2)fail()
    else success()
  }
  page.data.sheets=['first','middle','last']
  await page.saveImage()
  assert.equal(page.data.savedSheets,1)
  await page.saveImage()
  assert.deepEqual(attempts,['first','middle','middle','last'])
  assert.equal(page.data.savedSheets,0)
  const originalId=page.data.report.id
  const refresh=async()=>{
    const request=page.request
    const calls=[]
    page.request=async(action,params)=>{
      calls.push([action,params])
      return request.call(page,action,params)
    }
    page.data.report.rows[0].image='expired'
    await page.retryReport()
    page.request=request
    assert.deepEqual(calls,[['receipt',{id:originalId}]])
    assert.notEqual(page.data.report.rows[0].image,'expired')
    assert.equal(page.data.report.id,originalId)
  }
  await refresh()
  page.back()
  await page.remove(tap('W0'))
  page.tab(tap('我的'))
  await page.mine(tap('历史选款单'))
  await page.receipt(tap(page.data.history[0].id))
  await refresh()
  await page.repeat()
  assert.equal(page.data.cart.length,2)
  await page.loadBrand('APECTA')
  assert.equal(page.data.cart.length,0)
  assert.equal(page.data.likedLooks.length,0)
  await page.loadBrand(brand)
  assert.equal(page.data.cart.length,2)
  await page.detail(tap('W0'))
  page.toggleImage(tap('',{index:0}))
  page.back()
  await page.detail(tap('W1'))
  page.toggleImage(tap('',{index:1}))
  page.back()
  await page.detail(tap('W0'))
  assert.deepEqual(page.data.checkedImages,[true,false])
  assert.equal(page.data.downloads.length,2)
  page.choose(tap(null,{sku:'W0'}))
  page.inputQty({...tap(null,{i:0,j:0}),detail:{value:'8'}})
  page.fetchedAt=0
  await page.renew(false)
  assert.equal(page.data.items[0].variants[0].qty,8)
  assert.equal(page.data.page,'搭配选款')
  const remote=wx.cloud.callFunction
  let resume
  const delay=new Promise(resolve=>{resume=resolve})
  const stale=await handle(store,'buyer',{action:'browse',brand},now)
  let lost=true
  wx.cloud.callFunction=async options=>{
    if(options.data.action==='browse'){
      await delay
      return {result:{ok:true,data:stale}}
    }
    const response=await remote(options)
    if(lost){lost=false;throw Error('lost response')}
    return response
  }
  const pendingRefresh=page.renew(false,true)
  await page.save()
  assert.equal(notice,'连接失败，请稍后重试')
  assert.equal(Object.values(page.editing)[0].qty,8)
  await page.save()
  assert.equal(notice,'已选好')
  resume()
  await pendingRefresh
  assert.equal(page.data.items[0].variants[0].qty,8)
  assert.equal(page.data.cart.find(line=>line.id===page.data.items[0].variants[0].id).qty,8)
  assert.equal(page.data.page,'搭配选款')
  let respond
  global.wx.cloud.callFunction=()=>new Promise(resolve=>{respond=resolve})
  const pending=page.mine(tap('历史选款单'))
  page.failed({code:'REVOKED',message:'已撤销'})
  respond({result:{ok:true,data:[{created:now,count:5}]}})
  await pending
  assert.equal(page.data.stage,'error')
  for(const key of ['history','items','cart','downloads','results','album','fresh','likedLooks','fold','hot']){
    assert.deepEqual(page.data[key],[])
  }
  assert.equal(page.source,null)
  assert.equal(page.data.wave,null)
})
test('报单画布只绘制五列、品牌和合计，无价格或预订文字',async()=>{
  const labels=[]
  const ctx=new Proxy({fillText:t=>labels.push(t)},{get:(obj,k)=>obj[k]||(()=>{})})
  const canvas={getContext:()=>ctx,createImage:()=>({width:100,height:120,set src(v){this.onload()}})}
  global.wx={canvasToTempFilePath:opts=>opts.success({tempFilePath:'test.png'})}
  const row={image:'test.jpg',sku:'25195',color:'米灰',hex:'#888888',size:'M',qty:10,priceFen:12800}
  const path=await render(canvas,{brand,rows:[row,{...row,size:'L',qty:2}],confirmation:'预订'})
  assert.equal(path,'test.png')
  assert.deepEqual(labels,[brand,'选款单','商品图片','款号','颜色','尺码','数量','25195','米灰','M','10','25195','米灰','L','2','合计','1 款','12 件'])
})
