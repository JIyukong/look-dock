'use strict'
const batch=require('./import')
const groups={edit:['商品','波段','搭配','预览发布','历史版本'],clients:['客户','回访'],sync:['库存核对']}
const policies=['ask','open','closed']
const menus=roles=>roles.reduce((a,r)=>a.concat(groups[r]||[]),[])
const copy=data=>JSON.parse(JSON.stringify(data))
function replace(items,key,item){
  const index=items.findIndex(i=>i[key]===item[key])
  if(index<0)items.unshift(item)
  else items[index]=item
}
function idFactory(seed){
  let n=0
  return ()=>seed+'_'+(++n)
}
function specs(p){
  return p.variants.map(v=>[v.color,v.hex,v.size,v.policy||''].join(' ').trim()).join('\n')
}
function product(draft,p,values,images,seed){
  const sku=(p?p.sku:values.sku).trim()
  const name=values.name.trim(),category=values.category.trim()
  if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(sku)||!name||!category)throw Error('请核对款号、名称和品类')
  if(!p&&draft.products.some(i=>i.sku.toUpperCase()===sku.toUpperCase()))throw Error('已有此款号')
  if(!/^\d{1,7}(\.\d{1,2})?$/.test(values.price)||Number(values.price)<=0)throw Error('请核对批发价')
  const ids=idFactory(seed),variants=[]
  for(const line of values.specs.trim().split(/\r?\n/)){
    const [color,hex,sizes,policy='',extra]=line.trim().split(/\s+/)
    if(!color||!/^#[a-f0-9]{6}$/i.test(hex)||!sizes||extra||policy&&!policies.includes(policy))throw Error('规格示例：米白 #ede5d8 S,M,L')
    for(const size of sizes.split(/[,，、]/)){
      if(!size||variants.some(v=>v.color===color&&(v.size===size||v.hex!==hex)))throw Error('尺码重复、缺失或同色的色值不一致')
      const old=p&&p.variants.find(v=>v.color===color&&v.size===size)
      variants.push({color,size,hex,id:old?old.id:ids(),policy})
    }
  }
  if(!images.length||images.length>24)throw Error('每款需要 1 到 24 张原图')
  return {...p,brand:draft.brand,sku,name,category,priceFen:Math.round(Number(values.price)*100),
    wave:values.wave,policy:values.policy,selling:values.selling.trim(),images,variants}
}
function parseBatch(draft,text,files,wave,seed){
  return batch({text,files,wave,brand:draft.brand,products:draft.products,makeId:idFactory(seed)})
}
function summarize(t){
  const rate=(n,d)=>d?(100*n/d).toFixed(1)+'%':'无样本'
  return [['本周到访',t.visitors],['上周客户回访率',rate(t.returned,t.previous)],['同套多款选款率',rate(t.combined,t.styled)],['查看详情',t.viewed],['收藏',t.favorited],['选款',t.selected],['生成报单',t.reported]]
}
const weeklyReport=require('./weekly')
module.exports={menus,copy,replace,specs,product,parseBatch,summarize,policies,weeklyReport}
