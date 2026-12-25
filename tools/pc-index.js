'use strict'
// Export a local, private index from the reviewed ERP sheets. Never package it in the website.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const prepare=require('../miniprogram/pages/staff/import')
const base=path.resolve(process.argv[2])
const index={version:1,brands:{}},shorts=new Set()
for(const brand of ['WELOVER','APECTA']){
  const root=path.join(base,brand), lines=[],photos=[],hashes={}
  for(const batch of fs.readdirSync(root).filter(n=>/^\d+$/.test(n)).sort()){
    const dir=path.join(root,batch)
    lines.push(...fs.readFileSync(path.join(dir,'录款.txt'),'utf8').replace(/^\uFEFF/,'').split(/\r?\n/).filter(l=>!l.startsWith('款号\t')))
    for(const name of fs.readdirSync(path.join(dir,'原图'))){
      const bytes=fs.readFileSync(path.join(dir,'原图',name))
      photos.push({name,size:bytes.length})
      hashes[name]=createHash('sha256').update(bytes).digest('hex')
    }
  }
  const text=lines.join('\n')
  const list=prepare({text,files:photos,brand,products:[],wave:'review',makeId:()=>''})
  const styles=list.map(({product,files})=>{
    const sku=product.sku,short=sku.slice(4)
    assert.ok(short&&!shorts.has(short.toUpperCase()),'短款号重复或缺失')
    shorts.add(short.toUpperCase())
    return {sku,images:files.map(file=>hashes[file.name])}
  })
  index.brands[brand]={text,styles}
  console.log(brand,styles.length,photos.length)
}
fs.writeFileSync(path.join(base,'电脑录款索引.json'),JSON.stringify(index),{flag:'wx'})
