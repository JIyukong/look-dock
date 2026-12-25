'use strict'
// Exercise the packaged cloud entry points against in-memory SDK adapters. No cloud writes.
const path=require('node:path')
const fs=require('node:fs')
const assert=require('node:assert/strict')
const {createRequire}=require('node:module')
const {compileFunction}=require('node:vm')
const {verify}=require('./candidate')
const {draft,form}=require('../tests/fixture')
const name=process.argv[2]
assert.match(name,/^rc-[A-Za-z0-9_-]{6}$/)
const dir=path.resolve(__dirname,'../output/candidates',name)
verify(dir)
const env=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'))).variables
env.SCF_NAMESPACE=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'))).env
let records=new Map(),actor='owner',appid=env.STALL_APPID
const adapter={
  init(){},getWXContext(){return {OPENID:actor,APPID:appid}},
  database(){return {collection(table){
    const allowed={sl2_visits:['customer','weeks'],sl2_revisions:['archived','catalog.products.sku'],
      sl2_customers:['city','surname','kind','joined','active','phone','notice','lastVisit'],
      sl2_invites:['tail','test','created','expires','owner','enabled']}[table]
    assert.ok(allowed)
    let filters,fields,offset,limit
    return {
      where(w){filters=w;return this},
      orderBy(){return this},skip(i){offset=i;return this},limit(n){limit=n;return this},
      field(p){
        assert.deepEqual(Object.keys(p).sort(),['_id',...allowed.map(k=>'value.'+k)].sort())
        fields=allowed
        return this
      },
      async get(){
        const data=[]
        for(const [key,row] of records){
          if(!key.startsWith(table+'/'))continue
          if(!Object.entries(filters).every(([field,v])=>field.split('.').reduce((r,k)=>r?.[k],row)===v))continue
          const value={}
          for(const field of fields){
            if(field==='catalog.products.sku')value.catalog={products:row.value.catalog.products.map(({sku})=>({sku}))}
            else value[field]=row.value[field]
          }
          data.push({_id:key.split('/')[1],value})
        }
        return {data:data.slice(offset,offset+limit)}
      }
    }
  },runTransaction:async work=>{
    const copy=structuredClone(records)
    const result=await work({collection(table){
      assert.match(table,/^sl2_[a-z]+$/)
      return {doc(id){
        const key=table+'/'+id
        return {get:async()=>({data:structuredClone(copy.get(key))}),set:async({data})=>copy.set(key,structuredClone(data))}
      }}
    }})
    records=copy
    return result
  }}},
  async getTempFileURL({fileList}){
    return {fileList:fileList.map(({fileID,maxAge})=>{
      assert.ok(fileID.startsWith(env.STALL_MEDIA_PREFIX)&&maxAge===600)
      return {fileID,tempFileURL:'https://fixture.invalid/'+fileID.slice(env.STALL_MEDIA_PREFIX.length)}
    })}
  }
}
function loadEntry(fn){
  const file=path.join(dir,'cloudfunctions',fn,'index.js')
  const local=createRequire(file)
  const mod={exports:{}}
  const resolve=id=>{
    if(id==='wx-server-sdk')return adapter
    if(id==='@cloudbase/node-sdk')return {parseContext:()=>({environment:actor?{WX_OPENID:actor,WX_APPID:appid}:actor===null?{}:{TCB_UUID:'machine-only'}})}
    assert.ok(id.startsWith('./')||id==='node:crypto')
    return local(id)
  }
  compileFunction(fs.readFileSync(file,'utf8'),['module','exports','require','process'],{filename:file})(mod,mod.exports,resolve,{env})
  return (action,params={})=>mod.exports.main({brand:'WELOVER',...params,action},{})
}
async function main(){
  const manage=loadEntry('stallOperations'),shop=loadEntry('stallShowroom')
  if(fs.readFileSync(path.join(dir,'cloudfunctions/stallShowroom/index.js'),'utf8').includes('parseContext')){
    actor=null
    adapter.getWXContext=()=>({OPENID:'buyer',APPID:appid})
    assert.equal((await shop('session',{OPENID:'buyer',APPID:appid})).code,'LOGIN')
    adapter.getWXContext=()=>({OPENID:actor,APPID:appid})
    actor='owner'
  }
  const control='sl2_staff/maintenance'
  const blocked=async()=>{
    const prior=structuredClone(records),savedActor=actor
    actor='new-buyer'
    for(const brand of ['WELOVER','APECTA']){
      for(const action of ['session','register','browse','report','gallery']){
        assert.equal((await shop(action,{...form,brand,showroomPaused:false})).code,'MAINTENANCE')
      }
    }
    actor=savedActor
    assert.deepEqual(records,prior)
  }
  assert.equal((await manage('adminAccess')).data,false)
  assert.equal((await shop('register',form)).code,'INVALID')
  assert.equal(records.size,0)
  records.set(control,{value:{paused:true}})
  const uid=(await manage('identity')).data.id
  await blocked()
  assert.equal((await manage('session')).code,'MAINTENANCE')
  records.set(control,{value:{paused:false,showroomPaused:true}})
  records.set('sl2_staff/admin',{value:{active:false,trial:{uid,expires:Date.now()+60000}}})
  assert.equal((await manage('adminAccess')).data,false)
  assert.equal((await shop('browse',{ownerPreview:true})).code,'MAINTENANCE')
  records.set('sl2_staff/admin',{value:{active:true,uid}})
  assert.equal((await manage('adminAccess')).data,true)
  if(fs.readFileSync(path.join(dir,'cloudfunctions/stallOperations/index.js'),'utf8').includes('desktopRelease')){
    const desktopToken='a'.repeat(64)
    const digest=require('node:crypto').createHash('sha256').update(desktopToken).digest('hex')
    const code='00123456',pc={desktopToken,desktopRelease:name}
    records.set('sl2_staff/desktopPending',{value:{code,digest,expires:Date.now()+120000,release:'previous'}})
    assert.equal((await manage('approveDesktop',{code})).code,'MAINTENANCE')
    records.get(control).value.desktopRelease=name
    assert.equal((await manage('approveDesktop',{code})).code,'LOGIN')
    records.get('sl2_staff/desktopPending').value.release=name
    adapter.getWXContext=()=>({OPENID:'owner',APPID:appid})
    actor=null
    for(const request of [pc,{desktopToken:''},{desktopRelease:name},{}]){
      const result=await manage('draft',request)
      assert.equal(result.ok,false)
      assert.equal(result.data,undefined)
    }
    actor='owner'
    adapter.getWXContext=()=>({OPENID:actor,APPID:appid})
    assert.equal((await manage('session',pc)).code,'LOGIN')
    assert.ok((await manage('approveDesktop',{code})).ok)
    actor=null
    assert.ok((await manage('session',pc)).ok)
    assert.equal((await manage('session',{...pc,desktopRelease:'previous'})).code,'LOGIN')
    records.get(control).value.desktopRelease='paused'
    assert.equal((await manage('draft',pc)).code,'MAINTENANCE')
    assert.ok((await manage('closeDesktop',pc)).ok)
    records.get(control).value.desktopRelease=name
    assert.equal((await manage('session',pc)).code,'LOGIN')
    actor='owner'
    console.log('PC release checked at pairing, access, suspension and logout')
  }
  for(const brand of ['WELOVER','APECTA']){
    const empty=await manage('draft',{brand})
    assert.equal(empty.data.version,0)
    assert.equal(empty.data.draft.products.length,0)
    const d=draft(brand)
    let n=0
    const photo=()=>env.STALL_MEDIA_PREFIX+brand+'/'+(++n).toString(16).padStart(32,'0')+'.jpg'
    d.waves[0].hero=photo()
    d.looks[0].photos=[photo(),photo(),photo()]
    for(const product of d.products)product.images=[photo()]
    assert.ok((await manage('save',{brand,draft:d,version:0})).ok)
    assert.ok((await manage('publish',{brand,version:1,confirm:true})).ok)
    await blocked()
  }
  actor=''
  records.set('sl2_staff/sync',{value:{uid:'machine-only',active:true}})
  const target={environment:env.SCF_NAMESPACE,destination:'production'}
  assert.equal((await manage('syncSession')).code,'DENIED')
  assert.deepEqual((await manage('syncSession',target)).data,{roles:['sync'],...target})
  assert.equal((await manage('session',target)).code,'DENIED')
  const snapshots=[],at=Date.now()
  for(const brand of ['WELOVER','APECTA']){
    const {products,revision}=(await manage('mapping',{brand,...target})).data
    snapshots.push({brand,at,revision,stock:products.flatMap(p=>p.variants.map(v=>({id:v.id,sku:p.sku,available:3}))),
      shipments:[],unknown:[]})
  }
  const request={...target,at,snapshots}
  const before=structuredClone(records)
  assert.equal((await manage('batch',{...request,destination:'isolated'})).code,'DENIED')
  assert.equal((await manage('batchFailure',{...request,environment:'wrong'})).code,'DENIED')
  assert.deepEqual((await manage('checkBatch',request)).data,{dryRun:true,brands:['WELOVER','APECTA'],at})
  assert.deepEqual(records,before)
  assert.equal((await manage('batch',request)).data.changed,true)
  const saved=structuredClone(records)
  assert.deepEqual((await manage('checkBatch',request)).data.brands,[])
  assert.equal((await manage('batch',request)).data.changed,false)
  assert.deepEqual(records,saved)
  actor='owner'
  console.log('Packaged sync: environment, channel, no-write check, dual-brand commit and replay OK')
  const {code}= (await manage('invite')).data
  actor='customer'
  const pending=structuredClone(records)
  assert.equal((await shop('register',{...form,code})).code,'MAINTENANCE')
  assert.deepEqual(records,pending)
  records.set(control,{value:{paused:false,showroomPaused:false}})
  console.log('Empty launch: closed during binding, partial publication and sync; invite unspent')
  assert.equal((await manage('session',{uid})).code,'DENIED')
  assert.equal((await shop('register',{code,consent:true,ownerPreview:true})).ok,false)
  assert.ok((await shop('register',{...form,code})).ok)
  const view=(await shop('browse')).data
  assert.ok(view.looks[0].photos.length===3&&view.looks[0].photos.every(s=>s.startsWith('https://fixture.invalid/WELOVER/')))
  assert.ok((await shop('select',{changes:[{id:'25195_1M',qty:10}]})).ok)
  const receipt=(await shop('report')).data
  assert.equal(receipt.rows[0].qty,10)
  assert.equal((await shop('receipt',{brand:'APECTA',id:receipt.id})).code,'INVALID')
  const selected=id=>shop('select',{changes:[{id,look:'look1',qty:1}]})
  const state=table=>[...records.entries()].find(([k])=>k.startsWith('sl2_'+table+'/'))[1].value
  assert.ok((await selected('W0')).ok)
  const first=state('selections').cart.find(line=>line.id==='W0')
  assert.ok(Number.isInteger(first.lookWeek))
  first.lookWeek--
  assert.ok((await selected('W1')).ok)
  assert.ok(!state('visits').weeks.at(-1).combined)
  assert.ok((await selected('W0')).ok)
  assert.equal(state('visits').weeks.at(-1).combined,true)
  assert.ok((await shop('report')).data.rows.every(row=>!('lookWeek' in row)))
  actor='owner'
  const buyerId=[...records.keys()].find(k=>k.startsWith('sl2_customers/')).split('/')[1]
  assert.equal((await manage('customers')).data.rows[0].phone,form.phone.slice(-4))
  assert.equal((await manage('invites')).data.rows[0].state,'已使用')
  assert.equal((await manage('insights')).data.stats.combined,1)
  assert.deepEqual((await manage('revisions')).data,[])
  const savedDraft=(await manage('draft')).data
  const changed=structuredClone(savedDraft.draft)
  changed.products[0].name='模拟第二版'
  assert.ok((await manage('save',{draft:changed,version:1})).ok)
  assert.ok((await manage('publish',{version:2,confirm:true})).ok)
  const revisions=(await manage('revisions')).data
  assert.equal(revisions.length,1)
  assert.equal(revisions[0].count,savedDraft.draft.products.length)
  assert.deepEqual(Object.keys(revisions[0]).sort(),['archived','count','id'])
  assert.ok((await manage('restore',{version:2,id:revisions[0].id})).ok)
  assert.equal((await manage('draft')).data.draft.products[0].name,savedDraft.draft.products[0].name)
  assert.equal(records.get('sl2_catalog/WELOVER').value.products[0].name,'模拟第二版')
  console.log('Populated revision list and draft-only rollback OK')
  const correction={customer:buyerId,version:0,confirm:true,patch:{city:'模拟新城市'}}
  assert.equal((await manage('correctCustomer',correction)).data.changed,true)
  assert.equal((await manage('customer',{customer:buyerId})).data.city,'模拟新城市')
  assert.equal((await manage('correctCustomer',correction)).code,'INVALID')
  actor='customer'
  assert.equal((await manage('correctCustomer',{...correction,version:1})).code,'DENIED')
  assert.deepEqual((await shop('receipt',{id:receipt.id})).data.rows,receipt.rows)
  console.log('Packaged owner correction: version, access and receipt preserved')
  records.set(control,{value:{paused:false,showroomPaused:true}})
  const paused=structuredClone(records)
  for(const brand of ['WELOVER','APECTA']){
    actor='customer'
    for(const action of ['session','browse','receipt','register','gallery','report','select','history']){
      assert.equal((await shop(action,{brand,showroomPaused:false})).code,'MAINTENANCE')
    }
    actor='owner'
    assert.ok((await manage('draft',{brand})).ok)
    assert.match((await manage('session',{stockAlerts:true})).data.alerts[0],/客户展厅已暂停/)
  }
  assert.deepEqual(records,paused)
  console.log('Customer-only hold: both storefronts closed, admin drafts accessible')
  for(const value of [{paused:true},{paused:'false'},{}]){
    records.set(control,{value})
    const snapshot=structuredClone(records)
    for(const brand of ['WELOVER','APECTA']){
      actor='customer'
      for(const action of ['browse','report','select','register','favorite','history','gallery']){
        assert.equal((await shop(action,{brand,paused:false,changes:[{id:'W0',qty:0}]})).code,'MAINTENANCE')
      }
      actor='owner'
      for(const action of ['invite','publish','allocate','batch','revoke','session']){
        assert.equal((await manage(action,{brand,confirm:true,paused:false})).code,'MAINTENANCE')
      }
    }
    assert.deepEqual(records,snapshot)
  }
  records.set(control,{value:{paused:false}})
  assert.equal((await manage('adminAccess')).data,true)
  actor='customer'
  assert.equal((await shop('browse')).data.cart.length,3)
  assert.equal((await shop('receipt',{id:receipt.id})).data.rows[0].qty,10)
  console.log('Maintenance hold and resume OK, existing selection and receipt retained')
  const buyer=[...records.keys()].find(k=>k.startsWith('sl2_customers/')).split('/')[1]
  actor='owner'
  assert.ok((await manage('revoke',{customer:buyer})).ok)
  actor='customer'
  assert.equal((await shop('browse',{ownerPreview:true})).code,'REVOKED')
  appid='other'
  assert.equal((await shop('session')).code,'LOGIN')
  assert.equal((await manage('identity')).code,'LOGIN')
  console.log('Packaged entry points OK: single owner, two catalogs, no trial access, consent, selection, receipt, revocation and app identity')
}
async function verifyAll(){
  await main()
  if(process.argv[3]==='--packs'){
    records=new Map()
    actor='owner'
    appid=env.STALL_APPID
    await require('./launch-packs')({dir,env,put:(key,row)=>records.set(key,row),manage:loadEntry('stallOperations'),
      shop:loadEntry('stallShowroom'),as:id=>{actor=id}},process.argv[4])
  }
}
verifyAll().catch(err=>{console.error(err.name,err.stack.split('\n').find(line=>line.includes('check-runtime.js')||line.includes('launch-packs.js')));process.exitCode=1})
