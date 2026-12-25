'use strict'
// 每行一个颜色，尺码可用逗号分隔。保持价格为整数分。
function prepareBatch({text,files,brand,wave,products,makeId=()=>crypto.randomUUID().replaceAll('-','')}) {
  const bySku=new Map()
  const spelling=new Map()
  const indexed=new Map()
  const reserved=new Set(products.map(p=>p.sku.toUpperCase()))
  const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/)
  for(const [line,raw] of lines.entries()){
    if(!raw.trim())continue
    const fields=raw.split('\t').map(s=>s.trim())
    const [sku,name,category,price,color,hex,sizes,selling='']=fields
    if(line===0&&sku==='款号')continue
    function verify(ok,msg){if(!ok)throw Error('第 '+(line+1)+' 行，'+msg)}
    verify(fields.length>=7&&fields.length<=8,'请从表格复制 7 到 8 列')
    verify(/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(sku)&&!Object.hasOwn(Object.prototype,sku),'款号无效')
    verify(!reserved.has(sku.toUpperCase()),'已有款号 '+sku+'，请单独编辑')
    const original=spelling.get(sku.toUpperCase())
    verify(!original||original===sku,'款号大小写不统一，请核对 '+sku+' 和 '+original)
    spelling.set(sku.toUpperCase(),sku)
    verify(name&&category&&color&&/^#[0-9a-f]{6}$/i.test(hex),'请检查品名、品类、颜色和色值')
    verify(/^\d{1,7}(\.\d{1,2})?$/.test(price)&&Number(price)>0,'批发价格式不正确')
    const priceFen=Math.round(Number(price)*100)
    const product=bySku.get(sku)||{brand,wave,sku,name,category,priceFen,selling,variants:[],images:[]}
    verify(product.priceFen===priceFen && product.name===name && product.category===category && product.selling===selling,'同款的品名、批发价、品类和卖点须一致')
    for(const size of sizes.split(/[,，、]/).map(s=>s.trim())){
      verify(size&&!product.variants.some(v=>v.color===color&&v.size===size),'尺码为空或重复')
      verify(!product.variants.some(v=>v.color===color&&v.hex!==hex),'相同颜色的色值不同')
      product.variants.push({id:makeId(),color,hex,size})
    }
    bySku.set(sku,product)
  }
  if(!bySku.size)throw Error('请粘贴商品资料')
  for(const file of files){
    if(!file.size){
      if(!file.name)continue
      throw Error('图片为空，请重新选择 '+file.name)
    }
    const match=file.name.match(/^(.+)@(\d{1,3})\.(?:jpe?g|png|webp)$/i)
    if(!match||!bySku.has(match[1]))throw Error('无法匹配图片 '+file.name+'，请按 款号@序号.jpg 命名')
    const [,sku,position]=match
    if(!indexed.has(sku))indexed.set(sku,new Map())
    if(indexed.get(sku).has(+position))throw Error('图片序号重复 '+file.name)
    indexed.get(sku).set(+position,file)
    if(indexed.get(sku).size>24)throw Error(sku+' 单款图片不能超过 24 张')
  }
  for(const sku of bySku.keys())if(!indexed.has(sku))throw Error('缺少 '+sku+' 的图片')
  return [...bySku.values()].map(product=>({product,files:[...indexed.get(product.sku)].sort((a,b)=>a[0]-b[0]).map(row=>row[1])}))
}
if(typeof module!=='undefined')module.exports=prepareBatch
