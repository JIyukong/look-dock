const test=require('node:test')
const assert=require('node:assert/strict')
const {brand,form,draft,memory,now}=require('./fixture')
const {publication}=require('../cloudfunctions/stallShowroom/domain')
const {handle,userKey}=require('../cloudfunctions/stallShowroom/service')
const sign=require('../cloudfunctions/stallShowroom/media')
const prefix='cloud://env.bucket/sl2test/'
test('50 款各 10 图，列表只签首图和画册图，按款获取原图且下架、撤权后不再签发',async()=>{
  const store=memory(),d=draft()
  d.waves[0].hero=prefix+'cover.png'
  d.looks[0].photos=[prefix+'look.png']
  for(let i=d.products.length;i<50;i++){
    const sku='C'+i
    d.products.push({...d.products[1],sku,variants:[{...d.products[1].variants[0],id:sku}]})
  }
  for(const p of d.products)p.images=Array.from({length:10},(_,i)=>prefix+brand+'/'+p.sku+'-'+i+'.jpg')
  d.products.find(p=>p.sku==='C49').colorIndex=1
  const publish=()=>store.put('catalog',brand,publication(brand,d,null,now))
  publish()
  const call=(action,opts)=>handle(store,'one',{brand,action,...opts},now)
  await call('register',form)
  let count=0
  const cloud={async getTempFileURL({fileList}){
    assert.ok(fileList.length<=50)
    count+=fileList.length
    return {fileList:fileList.map(({fileID})=>({fileID,tempFileURL:'https://cdn.example/'+fileID.slice(prefix.length)+'?sign='+'a'.repeat(210)}))}
  }}
  const before=await sign(cloud,'browse',await call('browse'),prefix)
  assert.equal(count,502)
  count=0
  const after=await sign(cloud,'browse',await call('browse',{coversOnly:true}),prefix)
  assert.equal(count,52)
  assert.ok(after.products.every(p=>p.images.length===1&&p.imageCount===10))
  assert.ok(JSON.stringify(after).length<JSON.stringify(before).length/2)
  const gallery=async skus=>sign(cloud,'gallery',await call('gallery',{skus,view:true}),prefix)
  assert.equal(after.products.find(p=>p.sku==='C49').colorIndex,1)
  // Reassign color photo without changing the cover or number of files.
  d.products.find(p=>p.sku==='C49').colorIndex=0
  publish()
  const [latest]=await gallery(['C49'])
  assert.equal(latest.images.length,10)
  assert.equal(latest.colorIndex,0)
  assert.deepEqual(await gallery(['A001','cloud://other/secret']),[])
  await assert.rejects(gallery(d.products.slice(0,6).map(p=>p.sku)),/1 到 5/)
  d.products.pop()
  publish()
  assert.deepEqual(await gallery(['C49']),[])
  store.put('customers',userKey('one'),{active:false})
  await assert.rejects(gallery(['C48']),/撤销/)
  assert.equal(count,62)
})
