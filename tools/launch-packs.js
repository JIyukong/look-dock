'use strict'
// Only called by check-runtime with in-memory adapters. No CloudBase transport.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {reader}=require('./verify-packs')
const {sync}=require('../operations/daily')
const {form}=require('../tests/fixture')
module.exports=async function({dir,env,put,manage,shop,as},folder){
  const root=fs.realpathSync(path.join(__dirname,'../erp/private'))
  folder=fs.realpathSync(folder)
  assert.ok(folder.startsWith(root+path.sep))
  const {parseBatch}=require(path.join(dir,'miniprogram/pages/staff/model'))
  const {openPack,imageBytes}=require(path.join(dir,'miniprogram/pages/staff/pack'))
  const call=async(action,args)=>{
    const response=await manage(action,args)
    if(!response.ok)console.log(action,response.code,String(response.message).slice(0,48))
    assert.ok(response.ok,action+' '+response.code)
    return response.data
  }
  const control='sl2_staff/maintenance'
  put(control,{value:{paused:false,showroomPaused:true}})
  const uid=(await call('identity')).id
  put('sl2_staff/admin',{value:{active:true,uid}})
  const cases=[
    ['WELOVER',32,308,'164K16230',3,'164G189014',2],
    ['APECTA',10,97,'263S296169',1,'263S296170',5]
  ]
  const hashes=new Map()
  for(const [brand,count,photos,first,a,second,b] of cases){
    const expected=JSON.parse(fs.readFileSync(path.join(folder,'..',brand+'-mapping.json'),'utf8'))
    let version=0,total=0
    const allocate=async count=>call('allocate',{brand,count})
    const media=file=>env.STALL_MEDIA_PREFIX+brand+'/'+file
    const wave={id:(await allocate(1))[0],season:'2026 秋冬',number:1,hero:media((await allocate(1))[0]+'.jpg')}
    const draft={brand,products:[],waves:[wave],current:wave.id,looks:[]}
    const save=async()=>{version=(await call('save',{brand,version,draft})).version}
    await save()
    for(const zip of fs.readdirSync(folder).filter(n=>n.startsWith(brand+'-')&&n.endsWith('.zip')).sort()){
      const file=path.join(folder,zip)
      const pack=await openPack(reader,{path:file,size:fs.statSync(file).size},brand,false)
      const groups=parseBatch(draft,pack.rows,pack.files,wave.id,(await allocate(1))[0])
      for(const {product,files} of groups){
        const old=expected.products.find(r=>r.sku===product.sku)
        assert.equal(old.priceFen,product.priceFen)
        assert.equal(product.variants.length,old.variants.length)
        for(const v of product.variants){
          const match=old.variants.find(o=>o.color===v.color&&o.size===v.size)
          assert.ok(match&&match.id!==v.id)
        }
        const ids=await allocate(files.length)
        product.images=[]
        for(const f of files){
          const image=media(ids.shift()+path.extname(f.name))
          const bytes=await imageBytes(reader,file,f)
          hashes.set(image,createHash('sha256').update(Buffer.from(bytes)).digest('hex'))
          product.images.push(image)
          total++
        }
      }
      draft.products.unshift(...groups.map(g=>g.product))
      await save()
    }
    assert.equal(draft.products.length,count)
    assert.equal(total,photos)
    const photo=(sku,n)=>draft.products.find(p=>p.sku===sku).images[n-1]
    assert.ok(hashes.has(photo(first,a)))
    assert.equal(hashes.get(photo(first,a)),hashes.get(photo(second,b)))
    wave.hero=brand==='WELOVER'?photo(draft.products.find(p=>p.sku.slice(4)==='16249').sku,5):photo(first,a)
    assert.ok(hashes.has(wave.hero))
    draft.looks=[{id:(await allocate(1))[0],wave:wave.id,skus:[first,second],scene:true,photos:[photo(first,a)]}]
    await save()
    assert.equal((await call('preview',{brand,version})).products.length,count)
    assert.equal((await call('publish',{brand,version,confirm:true})).products,count)
    assert.equal((await shop('session')).code,'MAINTENANCE')
    console.log(brand,count,'styles',total,'originals',version-2,'packs')
  }
  as('')
  put('sl2_staff/sync',{value:{uid:'machine-only',active:true}})
  const send=({action,...data})=>call(action,{...data,environment:env.SCF_NAMESPACE,destination:'production'})
  const result=await sync(send,'rds-verified',{apply:true})
  assert.equal(result.status.changed,true)
  assert.equal(result.batchReview.styles,42)
  assert.equal((await sync(send,'rds-verified',{apply:true})).status.changed,false)
  as('owner')
  const {code}=await call('invite')
  as('buyer')
  assert.equal((await shop('register',{...form,code})).code,'MAINTENANCE')
  put(control,{value:{paused:false,showroomPaused:false}})
  assert.ok((await shop('register',{...form,code})).ok)
  for(const [brand,count,,first,,second] of cases){
    const catalog=(await shop('browse',{brand,coversOnly:true})).data
    assert.equal(catalog.products.length,count)
    const live=result.summary.find(s=>s.brand===brand)
    const variants=catalog.products.flatMap(p=>p.variants)
    assert.equal(variants.length,live.confirmed+live.unknown)
    assert.equal(variants.filter(v=>v.count===null).length,live.unknown)
    assert.equal(catalog.hot.length,live.weeklyStyles)
    const changes=[first,second].map(sku=>{
      const vs=catalog.products.find(p=>p.sku===sku).variants
      return {id:(vs.find(v=>v.count>0)||vs[0]).id,qty:1,look:catalog.looks[0].id}
    })
    assert.ok((await shop('select',{brand,changes})).ok)
    const receipt=(await shop('report',{brand})).data
    assert.deepEqual(receipt.rows.map(r=>r.sku).sort(),[first,second].sort())
    assert.ok(receipt.rows.every(r=>r.image.startsWith('https://fixture.invalid/'+brand+'/')&&!('priceFen' in r)))
    as('owner')
    assert.equal((await call('insights',{brand})).stats.combined,1)
    as('buyer')
    console.log(brand,variants.length,'variants',live.unknown,'pending, look receipt and combined OK')
  }
}
