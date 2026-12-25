'use strict'
// Validate isolated test exports offline. Never connects or writes to CloudBase.
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {memory}=require('../tests/fixture')
const {display,report,brands}=require('../cloudfunctions/stallShowroom/domain')
const {selectionKey}=require('../cloudfunctions/stallShowroom/service')
const {staffRequest}=require('../operations/actions')
const {relocateTestCopy}=require('./recovery')
const attachLinks=require('../cloudfunctions/stallShowroom/media')
const stamp=process.argv[2]
assert.match(stamp,/^\d{8}-\d{6}$/)
const root=path.join(__dirname,'../output/restore-drill',stamp)
const {prefix,sha256}=JSON.parse(fs.readFileSync(path.join(root,'manifest.json')))
assert.match(prefix,/^cloud:\/\/[a-z0-9.-]+\/sl2test\/$/)
function verify(data,key){
  assert.equal(createHash('sha256').update(data).digest('hex'),sha256[key],'Damaged file')
}
const blobs=new Map()
for(const key of Object.keys(sha256)){
  assert.match(key,/^(db\.json|sl2test\/(WELOVER|APECTA)\/(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.png)$/)
  const bytes=fs.readFileSync(path.join(root,key))
  verify(bytes,key)
  assert.throws(()=>verify(bytes.subarray(1),key),/Damaged file/)
  blobs.set(key,bytes)
}
const db=JSON.parse(blobs.get('db.json'))
const destination='cloud://offline.invalid/sl2test/'
const {db:safe,references,originals}=relocateTestCopy(db,prefix,destination,blobs)
const store=memory({empty:true})
function walk(obj){
  if(typeof obj==='string'&&obj.startsWith('cloud://')){
    assert.ok(obj.startsWith(prefix))
    assert.ok(blobs.has('sl2test/'+obj.slice(prefix.length)),'Missing referenced file')
  }else if(obj&&typeof obj==='object')Object.values(obj).forEach(walk)
}
walk(db)
for(const [table,rows] of Object.entries(safe)){
  for(const {_id,value} of rows){
    assert.equal(store.get(table,_id),undefined)
    store.put(table,_id,value)
  }
}
for(const brand of brands){
  const catalog=store.get('catalog',brand),stock=db.stock.find(r=>r._id===brand).value
  const paused=display(catalog,store.get('stock',brand),Date.now())
  assert.equal(paused.freshness,'failed')
  assert.ok(!paused.hot.length&&paused.products.every(p=>p.variants.every(v=>v.count===null)))
  const page=display(catalog,stock,stock.at)
  assert.equal(page.products.length,4)
  assert.ok(page.hot.length)
  assert.equal(page.brand,brand)
  assert.equal(store.get('drafts',brand).draft.products.length,4)
}
assert.ok(db.history.length&&db.staff.length&&db.revisions.length>=2)
for(const {_id:key,value:history} of db.history){
  const selection=store.get('selections',key)
  assert.equal(key,selectionKey(selection.customer,selection.brand))
  assert.equal(store.get('customers',selection.customer).active,false)
  for(const entry of history.entries){
    const saved=store.get('reports',entry.id)
    assert.equal(saved.owner,key)
    assert.equal(saved.data.brand,selection.brand)
    assert.equal(saved.data.rows.reduce((n,r)=>n+r.qty,0),entry.count)
  }
  const brand=selection.brand,stock=db.stock.find(r=>r._id===brand).value
  const rebuilt=report(selection.cart,store.get('catalog',brand),stock,stock.at)
  const receipt=store.get('reports',history.entries[0].id).data
  assert.deepEqual(rebuilt.rows,receipt.rows)
  assert.equal(rebuilt.confirmation,receipt.confirmation)
  assert.match(rebuilt.confirmation,/预计 8 件需预订/)
}
async function drill(){
  const offline={
    async getTempFileURL({fileList}){
      return {fileList:fileList.map(({fileID})=>{
        assert.ok(fileID.startsWith(destination))
        const path=fileID.slice(destination.length)
        assert.ok(blobs.has('sl2test/'+path))
        return {fileID,tempFileURL:'https://offline.invalid/'+path}
      })}
    }
  }
  for(const {_id:brand,value:catalog} of safe.catalog){
    const page=display(structuredClone(catalog),store.get('stock',brand),Date.now())
    page.cart=safe.selections.filter(r=>r.value.brand===brand).flatMap(r=>structuredClone(r.value.cart))
    await attachLinks(offline,'browse',page,destination)
    assert.ok(page.products.every(p=>p.images.every(url=>url.startsWith('https://offline.invalid/'+brand+'/'))))
  }
  for(const {value:{data}} of safe.reports){
    const receipt=await attachLinks(offline,'receipt',structuredClone(data),destination)
    assert.ok(receipt.rows.every(row=>row.image.startsWith('https://offline.invalid/'+data.brand+'/')))
  }
  console.log('Offline media relocation OK:',references,'references,',originals,'distinct files')
  for(const {_id,value} of db.staff){
    for(const id of [_id,value.uid].filter(Boolean)){
      for(const action of ['session','syncSession'])await assert.rejects(staffRequest(store,id,{action}),{code:'DENIED'})
    }
  }
  assert.ok(safe.invites.every(row=>!row.value.enabled)&&safe.customers.every(row=>!row.value.active))
  const uid='offline-only'
  store.put('staff','admin',{uid:uid,active:true})
  const old=db.revisions.find(r=>r.value.catalog.products.length===5)
  const brand=old.value.catalog.brand
  const version=store.get('drafts',brand).version
  await staffRequest(store,uid,{brand,action:'restore',version,id:old._id})
  assert.equal(store.get('drafts',brand).draft.products.length,5)
  assert.equal(store.get('catalog',brand).products.length,4)
  console.log('Offline drill OK: both brands, originals, history, reports, rollback, corruption detection, all access and stock held')
}
drill().catch(e=>{console.error(e.name,e.code);process.exitCode=1})
