'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const {createHash}=require('node:crypto')
const {parseBatch}=require('../miniprogram/pages/staff/model')
const {publication,brands}=require('../cloudfunctions/stallShowroom/domain')
const swatch=require('./material-colors')
const name=process.argv[2]
assert.match(name,/^\d{8}-\d{6}$/)
const out=path.resolve(__dirname,'../erp/private/素材核对',name)
const data=JSON.parse(execFileSync('python',['-X','utf8','-c',
  "import json,sys,openpyxl;print(json.dumps(list(openpyxl.load_workbook(sys.argv[1],read_only=True).worksheets[0].values)[1:]))",
  path.join(out,'素材与库存核对.xlsx')],{encoding:'utf8'}))
const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const target=fs.mkdtempSync(path.join(out,'录款准备-'))
const summary=['品牌\t批次\t款数\t规格数\t图片数\t同款重复图片数']
for(const brand of brands){
  const map=JSON.parse(fs.readFileSync(path.join(out,brand+'-mapping.json')))
  const batches=[]
  for(const [group,short,sku,b,title,category,price,count] of data){
    if(group!==brand)continue
    assert.ok(b===brand&&/^[A-Za-z0-9_-]+$/.test(sku)&&sku.slice(4)===short&&short)
    const product=map.products.find(p=>p.sku===sku)
    assert.equal(Math.round(price*100),product.priceFen)
    const dir=path.join('D:/款号素材',short)
    const photos=fs.readdirSync(dir).filter(f=>/^(模特图|细节图)_\d+\.(jpg|png)$/i.test(f)).sort()
    assert.equal(photos.length,count)
    let batch=batches.at(-1)
    if(!batch||batch.files.length+count>100){
      const id=String(batches.length+1).padStart(2,'0')
      const folder=path.join(target,brand,id)
      fs.mkdirSync(path.join(folder,'原图'),{recursive:true})
      batch={id,folder,files:[],lines:['款号\t品名\t品类\t批发价\t颜色\t色值\t尺码'],products:[],duplicates:0}
      batches.push(batch)
    }
    const byColor=new Map()
    for(const v of product.variants){
      if(!byColor.has(v.color))byColor.set(v.color,[])
      byColor.get(v.color).push(v.size)
    }
    for(const [color,sizes] of byColor){
      const fields=[sku,title,category,price,color,swatch(color),sizes.join(',')]
      assert.ok(fields.every(f=>!/[\t\r\n]|^[=+@-]/.test(String(f))))
      batch.lines.push(fields.join('\t'))
    }
    const seen=new Set(),ordered=[]
    for(const f of photos){
      const src=path.join(dir,f),digest=hash(src)
      if(seen.has(digest)){batch.duplicates++;continue}
      seen.add(digest)
      const name=sku+'@'+seen.size+path.extname(f).toLowerCase()
      const dest=path.join(batch.folder,'原图',name)
      fs.copyFileSync(src,dest,fs.constants.COPYFILE_EXCL)
      assert.equal(hash(dest),digest)
      ordered.push(name)
      batch.files.push({name,size:fs.statSync(dest).size})
    }
    batch.products.push({product,ordered})
  }
  const draft={brand,waves:[{id:'w',season:'秋冬',number:1,hero:'local'}],current:'w',products:[],looks:[]}
  for(const batch of batches){
    const txt=path.join(batch.folder,'录款.txt')
    fs.writeFileSync(txt,'\uFEFF'+batch.lines.join('\r\n'))
    const parsed=parseBatch(draft,fs.readFileSync(txt,'utf8'),batch.files.slice().reverse(),'w','batch'+batch.id)
    assert.equal(parsed.length,batch.products.length)
    let variants=0
    for(const [i,{product,files}] of parsed.entries()){
      const expected=batch.products[i]
      assert.equal(product.sku,expected.product.sku)
      assert.equal(product.priceFen,expected.product.priceFen)
      assert.deepEqual(product.variants.map(v=>[v.color,v.size]),expected.product.variants.map(v=>[v.color,v.size]))
      product.images=files.map(f=>f.name)
      assert.deepEqual(product.images,expected.ordered)
      variants+=product.variants.length
      draft.products.push(product)
    }
    summary.push([brand,batch.id,parsed.length,variants,batch.files.length,batch.duplicates].join('\t'))
  }
  publication(brand,draft,null,Date.now())
}
fs.writeFileSync(path.join(target,'批次核对.txt'),'\uFEFF'+summary.join('\r\n'))
console.log(path.basename(target),summary.join('\n'))
