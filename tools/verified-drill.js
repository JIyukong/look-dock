'use strict'
// Real ERP read, in-memory isolated destination only. No CloudBase transport.
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {sync}=require('../operations/daily')
const {staffRequest}=require('../operations/actions')
const {brands,display,publication}=require('../cloudfunctions/stallShowroom/domain')
const {parseBatch}=require('../miniprogram/pages/staff/model')
const {memory}=require('../tests/fixture')

async function drill(folder){
  const store=memory({empty:true})
  store.put('staff','sync',{active:true,uid:'local-drill'})
  for(const brand of brands){
    const mapping=JSON.parse(fs.readFileSync(path.join(folder,brand+'-mapping.json'),'utf8'))
    assert.equal(mapping.brand,brand)
    const draft={brand,waves:[{id:'w',season:'秋冬',number:1}],current:'w',products:[],looks:[]}
    for(const id of fs.readdirSync(path.join(folder,brand)).filter(n=>/^\d+$/.test(n))){
      const dir=path.join(folder,brand,id)
      const files=fs.readdirSync(path.join(dir,'原图')).map(name=>({name,size:fs.statSync(path.join(dir,'原图',name)).size}))
      const groups=parseBatch(draft,fs.readFileSync(path.join(dir,'录款.txt'),'utf8'),files,'w','batch'+id)
      for(const group of groups){
        const p=group.product
        const expected=mapping.products.find(e=>e.sku===p.sku)
        assert.equal(expected.priceFen,p.priceFen)
        p.images=group.files.map(f=>f.name)
        for(const v of p.variants)v.id=expected.variants.find(ref=>ref.color===v.color&&ref.size===v.size).id
        draft.products.push(p)
      }
    }
    assert.equal(draft.products.length,mapping.products.length)
    draft.waves[0].hero=draft.products[0].images[0]
    store.put('catalog',brand,publication(brand,draft,null,Date.now()))
  }
  const call=e=>staffRequest(store,'local-drill',e,Date.now())
  const run=()=>sync(call,'rds-verified',{apply:true})
  const first=await run()
  assert.equal(first.status.changed,true)
  const before=brands.map(b=>store.get('stock',b))
  assert.equal((await run()).status.changed,false)
  for(const [i,brand] of brands.entries()){
    const stock=store.get('stock',brand),catalog=store.get('catalog',brand)
    assert.deepEqual(stock,before[i])
    const status=await call({action:'stockStatus',brand})
    const expected=first.summary.find(s=>s.brand===brand)
    assert.equal(status.pending,expected.unknown)
    assert.equal(status.count,status.pending+expected.confirmed)
    const client=display(catalog,stock,Date.now())
    assert.equal(client.products.flatMap(p=>p.variants).filter(v=>v.count===null).length,status.pending)
    assert.equal(client.hot.length,expected.weeklyStyles)
    console.log(brand,status.count,'specs',status.pending,'pending',client.hot.length,'shipped styles')
  }
  await call({action:'batchFailure',at:Date.now(),reason:'BALANCE'})
  for(const [i,brand] of brands.entries()){
    const status=await call({action:'stockStatus',brand})
    assert.equal(status.pending,status.count)
    const stock=store.get('stock',brand)
    assert.deepEqual(stock.available,before[i].available)
    const client=display(store.get('catalog',brand),stock,Date.now())
    assert.deepEqual(client.hot,[])
    assert.ok(client.products.every(p=>p.variants.every(v=>v.count===null)))
  }
  console.log('Memory only: repeat unchanged, both failed safely, original quantities retained')
}
drill(process.argv[2]).catch(e=>{console.error(e.message);process.exitCode=1})
