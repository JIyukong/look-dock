'use strict'
// Local simulator only. Nothing from this folder belongs in a cloud package.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {execFileSync}=require('node:child_process')
const {brands,publication,inventory}=require('../cloudfunctions/stallShowroom/domain')
const {handle}=require('../cloudfunctions/stallShowroom/service')
const {form}=require('../tests/fixture')
const name=process.argv[process.argv.indexOf('--materials')+1]
assert.match(name,/^\d{8}-\d{6}$/)
const out=path.resolve(__dirname,'../erp/private/素材核对',name)
const stocked=process.argv.includes('--stocked')
const routes=new Map()
function serve(req,res){
  const file=routes.get(req.url)
  if(!file)return false
  res.setHeader('Content-Type',file.endsWith('.png')?'image/png':'image/jpeg')
  fs.createReadStream(file).pipe(res)
  return true
}
const swatch=require('./material-colors')
const plan=stocked?[
  {hero:'16249',cover:4,color:'南瓜橘',pair:['16230','189014'],index:2,other:['16249','198161','15124']},
  {hero:'296169',cover:0,color:'霜灰色',pair:['296169','296170'],index:0,other:['26274','25195','25101']}
]:[
  {hero:'16251',pair:['16230','189014'],index:2,other:['16251','15146','196195']},
  {hero:'26274',pair:['296169','296170'],index:0,other:['26274','25195','25101']}
]
async function setup(store,base){
  if(process.argv.includes('--live-copy')){
    const source=require('./live-copy')
    for(const brand of brands){
      const {catalog,stock}=source(brand,(key,file)=>{
        routes.set('/'+key,file)
        return base+'/'+key
      })
      if(process.argv.includes('--full-gallery')){
        const product=catalog.products.find(p=>p.sku===catalog.looks[0].skus[0])
        const originals=product.images.slice()
        product.images=Array.from({length:24},(_,i)=>{
          if(i<originals.length)return originals[i]
          const url=originals[i%originals.length], alias='/'+randomUUID()+path.extname(url)
          routes.set(alias,routes.get(new URL(url).pathname))
          return base+alias
        })
      }
      store.put('catalog',brand,catalog)
      store.put('stock',brand,stock)
    }
    await handle(store,'local',form)
    return
  }
  const rows=JSON.parse(execFileSync('python',['-X','utf8','-c',
    "import json,sys,openpyxl;print(json.dumps(list(openpyxl.load_workbook(sys.argv[1],read_only=True).worksheets[0].values)[1:]))",
    path.join(out,'素材与库存核对.xlsx')],{encoding:'utf8'}))
  const mappings=brands.map(b=>JSON.parse(fs.readFileSync(path.join(out,b+'-mapping.json'))))
  const result=require('../operations/daily').convert('rds',mappings)
  for(const [i,brand] of brands.entries()){
    const {hero,pair,index,other}=plan[i],items=new Map()
    const products=rows.filter(r=>r[0]===brand).map(([,short,sku,b,title,category])=>{
      assert.equal(sku.slice(4),short)
      assert.equal(b,brand)
      assert.match(short,/^[0-9-]+$/)
      const dir=path.join('D:/款号素材',short)
      const files=fs.readdirSync(dir).filter(f=>/^(模特图|细节图)_\d+\.(png|jpg)$/i.test(f)).sort()
      const images=files.map(f=>{
        const route='/'+randomUUID()+path.extname(f)
        routes.set(route,path.join(dir,f))
        return base+route
      })
      const m=mappings[i].products.find(p=>p.sku===sku)
      const product={...m,name:title,category,brand,wave:'winter',images,
        variants:m.variants.map(v=>({...v,hex:swatch(v.color)}))}
      items.set(short,product)
      return product
    })
    const looks=[pair,...other.map(s=>[s])].map((ids,j)=>{
      const main=items.get(ids[0]),n=j?0:index
      const photos=[main.images[n],main.images[n?0:1],main.images[2+(n===2?1:0)]]
      if(!j){
        const target=fs.readFileSync(routes.get(new URL(photos[0]).pathname))
        assert.ok(items.get(ids[1]).images.some(url=>fs.readFileSync(routes.get(new URL(url).pathname)).equals(target)))
      }
      return {id:'set'+j,skus:ids.map(s=>items.get(s).sku),wave:'winter',photos,scene:j===0}
    })
    const {cover=0,color}=plan[i]
    const waves=[{id:'winter',season:'秋冬',number:1,hero:items.get(hero).images[cover]}]
    const catalog=publication(brand,{brand,products,waves,current:'winter',looks},null,Date.now())
    const snapshot=result.outputs[i].snapshot
    if(stocked){
      const available=new Map(snapshot.stock.map(r=>[r.id,r.available]))
      const units=(short,c)=>items.get(short).variants.filter(v=>!c||v.color===c)
        .reduce((total,v)=>total+(available.get(v.id)||0),0)
      assert.ok(units(hero,color)>0,'封面颜色已无可确认现货')
      for(const short of [...pair,...other])assert.ok(units(short)>0,short+' 已无可确认现货')
      if(i===1)assert.ok(units(pair[1],color)>0,'同色下装已无可确认现货')
      console.log('cover',hero,color,units(hero,color))
    }
    const selected=new Set(products.map(p=>p.sku))
    for(const key of ['stock','shipments'])snapshot[key]=snapshot[key].filter(r=>selected.has(r.sku))
    store.put('catalog',brand,catalog)
    store.put('stock',brand,inventory(catalog,snapshot,null,Date.now()))
    console.log(brand,products.length,products.reduce((n,p)=>n+p.images.length,0),'photos',snapshot.stock.length,'known stock')
  }
  await handle(store,'local',form)
}
async function test(page,tap,shot){
  for(const [i,brand] of brands.entries()){
    if(i)await tap('.header view',1)
    await page.waitFor(1500)
    assert.equal(await page.data('brand'),brand)
    assert.equal((await page.data('results')).length,[32,10][i])
    if(process.argv.includes('--detail-review')){
      await tap('.nav view',2)
      await tap('.strip image')
      for(let t=0;t<30&&await page.data('photoState')==='loading';t++)await page.waitFor(300)
      assert.equal(await page.data('photoState'),'ready')
      assert.ok((await page.data('related')).length)
      if(process.argv.includes('--full-gallery')){
        await tap('.download-open')
        await page.waitFor(500)
        const picks=await page.$$('.gallery .pick')
        assert.equal(picks.length,24)
        await tap('.gallery .pick',0)
        await shot(brand+'-24-first')
        const panel=await page.$('.material-panel'), footer=await page.$('.material-actions')
        const y=(await footer.offset()).top, before=(await picks[23].offset()).top
        await page.setData({materialTop:2400})
        await page.waitFor(800)
        const after=(await picks[23].offset()).top
        console.log({y,before,after,scroll:await (await page.$('.material-scroll')).size(),panel:await panel.size()})
        assert.ok(before>y&&after<y)
        assert.ok(Math.abs((await footer.offset()).top-y)<2)
        await tap('.gallery .pick',23)
        await shot(brand+'-24-last')
        assert.equal((await page.data('downloads')).length,2)
        return
      }
      await shot(brand+'-product')
      const section=await page.$('.detail-heading')
      const y=(await section.offset()).top
      await page.setData({position:y-260})
      await page.waitFor(700)
      await shot(brand+'-story')
      await tap('.download-open')
      await tap('.gallery .pick',1)
      await shot(brand+'-download')
      await tap('.close-material')
      await tap('.select-spec')
      assert.equal(await page.data('page'),'搭配选款')
      continue
    }
    await shot(brand+'-home')
    await tap('.nav view',2)
    await shot(brand+'-looks')
    await tap('.spread')
    assert.deepEqual((await page.data('items')).map(p=>p.sku.slice(4)),plan[i].pair)
    await tap('.back')
    await tap('.nav view',1)
    await shot(brand+'-category')
    await tap('.tile')
    for(let t=0;t<30&&await page.data('photoState')==='loading';t++)await page.waitFor(300)
    assert.equal(await page.data('photoState'),'ready')
    await shot(brand+'-detail')
  }
}
const shots=stocked?path.join(out,'现货候选'):out
if(stocked)fs.mkdirSync(shots,{recursive:true})
module.exports={setup,serve,test,out:shots}
