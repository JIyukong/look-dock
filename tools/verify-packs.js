'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {openPack,imageBytes}=require('../miniprogram/pages/staff/pack')
const {parseBatch}=require('../miniprogram/pages/staff/model')
const reader={readFile({filePath,position,length,success}){
  const data=new ArrayBuffer(length)
  const handle=fs.openSync(filePath,'r')
  try{assert.equal(fs.readSync(handle,new Uint8Array(data),0,length,position),length)}
  finally{fs.closeSync(handle)}
  success({data})
}}
async function check(dir){
  for(const brand of ['WELOVER','APECTA']){
    const draft={brand,products:[]},photos=new Map()
    const source=path.join(dir,'..',brand)
    for(const seq of fs.readdirSync(source)){
      const folder=path.join(source,seq,'原图')
      for(const name of fs.readdirSync(folder)){
        assert.ok(!photos.has(name))
        photos.set(name,path.join(folder,name))
      }
    }
    const count=photos.size
    const expected=JSON.parse(fs.readFileSync(path.join(dir,'..',brand+'-mapping.json')))
    for(const zip of fs.readdirSync(dir).filter(f=>f.startsWith(brand+'-')&&f.endsWith('.zip'))){
      const file=path.join(dir,zip)
      const pack=await openPack(reader,{path:file,size:fs.statSync(file).size},brand,false)
      const groups=parseBatch(draft,pack.rows,pack.files,'w',zip)
      for(const {product,files} of groups){
        const p=expected.products.find(r=>r.sku===product.sku)
        assert.equal(product.priceFen,p.priceFen)
        const specs=p=>p.variants.map(v=>[v.color,v.size]).sort()
        assert.deepEqual(specs(p),specs(product))
        for(const [i,f] of files.entries()){
          assert.equal(f.name.split('@')[1].split('.')[0],String(i+1))
          const raw=await imageBytes(reader,file,f)
          assert.ok(fs.readFileSync(photos.get(f.name)).equals(Buffer.from(raw)))
          photos.delete(f.name)
        }
        draft.products.push(product)
      }
    }
    assert.equal(draft.products.length,expected.products.length)
    assert.equal(photos.size,0)
    console.log(brand,draft.products.length,count,'OK')
  }
}
module.exports={reader}
if(require.main===module)check(process.argv[2]).catch(e=>{console.error(e.message);process.exitCode=1})
