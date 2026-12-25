'use strict'
// Prepare local first-release drafts and image-only upload directories.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {randomBytes,createHash}=require('node:crypto')
const prepare=require('../miniprogram/pages/staff/import')
const {publication}=require('../cloudfunctions/stallShowroom/domain')
const {mapping}=require('../operations/sync')
const root=path.resolve(__dirname,'../erp/private/素材核对/20261225-140202/录款准备-xO9OEt')
const idx=require(path.join(root,'电脑录款索引.json'))
const prefix=require('../output/candidates/rc-01infC/manifest.json').variables.STALL_MEDIA_PREFIX
assert.ok(prefix.endsWith('/sl2/'))
const out=fs.mkdtempSync(path.join(root,'首发-'))
const ids=new Map()
for(const [brand,hero,cover,first,second,angle,count] of [
 ['WELOVER','16249',4,'16230','189014',2,32],['APECTA','296169',0,'296169','296170',0,10]]){
 const dest=path.join(out,brand)
 fs.mkdirSync(dest)
 const files=fs.readdirSync(path.join(root,brand),{recursive:true}).filter(f=>/\.(png|jpg)$/i.test(f)).map(f=>{
   const file=path.join(root,brand,f)
   return {file,name:path.basename(f),size:fs.statSync(file).size}
 })
 const products=prepare({text:idx.brands[brand].text,files,brand,wave:'winter',products:[]}).map(({product,files})=>{
   const expected=idx.brands[brand].styles.find(s=>s.sku===product.sku)
   assert.equal(files.length,expected.images.length)
   product.images=files.map(({file},i)=>{
     const hash=createHash('sha256').update(fs.readFileSync(file)).digest('hex')
     assert.equal(hash,expected.images[i])
     if(!ids.has(hash)){
       const name=randomBytes(16).toString('hex')+path.extname(file)
       fs.copyFileSync(file,path.join(dest,name),fs.constants.COPYFILE_EXCL)
       ids.set(hash,prefix+brand+'/'+name)
     }
     assert.ok(ids.get(hash).startsWith(prefix+brand+'/'))
     return ids.get(hash)
   })
   return product
 })
 assert.equal(products.length,count)
 const find=id=>products.find(p=>p.sku.slice(4)===id)
 const main=find(first),other=find(second)
 assert.ok(other.images.includes(main.images[angle]))
 if(brand==='APECTA')assert.ok(find('25130')&&!find('289013'))
 const draft={brand,current:'winter',products,waves:[{id:'winter',season:'秋冬',number:1,hero:find(hero).images[cover]}],
   looks:[{id:'set0',wave:'winter',scene:true,skus:[main.sku,other.sku],photos:[main.images[angle],main.images[angle?0:1],main.images[angle===2?3:2]]}]}
 const catalog=publication(brand,draft,null,Date.now())
 fs.writeFileSync(path.join(out,brand+'-mapping.json'),JSON.stringify(mapping(catalog)))
 fs.writeFileSync(path.join(out,brand+'.json'),JSON.stringify(draft))
 console.log(brand,products.length,fs.readdirSync(dest).length)
}
console.log(out)
