'use strict'
const {createHash}=require('node:crypto')
const {check,brands,inventory,stockState}=require('../cloudfunctions/stallShowroom/domain')
const fingerprint=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')

function mapping(catalog,stock){
  const {brand}=catalog
  const products=catalog.products.map(p=>({sku:p.sku,priceFen:p.priceFen,
    variants:p.variants.map(({id,color,size})=>({id,color,size}))}))
  return {brand,at:stock?.at||null,failed:!!stock?.failed,revision:fingerprint(products),products}
}

// Never store file paths, raw parser errors, customer or supplier data in a health record.
const reasons={
  RECOVERY:'备份已恢复，请重新同步两个品牌的库存和出货',
  PRODUCTS:'未收到当天款号表',SALES:'未收到当天销售明细',STOCK:'未收到当天库存表',
  PERIOD:'销售日期有缺口，请核对停业或漏采',TIME:'文件时间不一致或已过期',
  COVERAGE:'在售色码缺行，请核对规格和仓库',SOURCE:'文件读取或数据校验失败',
  BALANCE:'商品档案与库存表数量不一致，请核对批次',MANUAL:'管理员标记同步失败'
}
const reasonCode=code=>typeof code==='string'&&Object.hasOwn(reasons,code)?code:'SOURCE'
function status(catalog,stock,now){
  const state=stockState(stock,now)
  let count=0,pending=0
  const products=catalog.products.map(p=>{
    const variants=p.variants.map(({id,color,size})=>{
      count++
      const available=state==='ready'?stock.available[id]??null:null
      if(available===null)pending++
      return {color,size,available}
    })
    return {sku:p.sku,priceFen:p.priceFen,variants,pending:variants.filter(v=>v.available===null).length}
  })
  const message=state==='failed'?reasons[reasonCode(stock.reason)]:state==='missing'?'尚未收到库存':
    state==='expired'?'库存已过期，请核对采集任务':pending?'部分色码待核':'库存已同步'
  return {state,message,count,pending,at:stock?.at||null,failedAt:stock?.failedAt||null,products}
}

function validateSnapshot(catalog,input,previous,at,now){
  const expected=mapping(catalog,previous)
  check(input?.brand===catalog.brand,'库存品牌与目标品牌不一致')
  check(input.revision===expected.revision,'上架商品已变更，请重新对照')
  check(Number.isSafeInteger(at)&&input.at===at&&at<=now&&at>=now-36*3600000&&at>0,'采集时间过早或不一致')
  check(!previous?.failedAt || previous.failedAt<=at,'采集记录早于失败时间')
  check(!previous?.recoveryAt||at>previous.recoveryAt,'请使用恢复后重新导出的数据')
  check(Array.isArray(input.stock)&&input.stock.length>0&&Array.isArray(input.unknown)&&Array.isArray(input.shipments),'库存明细不完整')
  const ids=new Set([...input.stock.map(s=>s?.id),...input.unknown])
  const all=expected.products.flatMap(p=>p.variants.map(v=>v.id))
  check(ids.size===all.length && all.every(id=>ids.has(id)) &&
    ids.size===input.stock.length+input.unknown.length,'库存必须覆盖所有规格或明确标记待核')
  const digest=fingerprint([input.revision,input.stock,input.shipments,input.unknown])
  if(previous?.at===at && previous.digest===digest && !previous.failed)return null
  return {...inventory(catalog,input,previous,now),digest,unknown:input.unknown.length}
}

async function batch(tx,event,now,uid){
  const {snapshots,action,at}=event
  const docs=[]
  for(const brand of brands){
    const previous=await tx.get('stock',brand)
    if(action==='batchFailure'){
      check(Number.isSafeInteger(at)&&at<=now,'无效采集时间')
      if(at>Math.max(previous?.at||0,previous?.failedAt||0)){
        docs.push({brand,value:{...previous,failed:true,failedAt:at,reason:reasonCode(event.reason)}})
      }
      continue
    }
    check(Array.isArray(snapshots)&&snapshots.length===brands.length,'需要两个品牌的完整快照')
    const catalog=await tx.get('catalog',brand)
    check(catalog?.brand===brand,'请先发布 '+brand+' 商品')
    const input=snapshots.find(s=>s.brand===brand)
    const value=validateSnapshot(catalog,input,previous,at,now)
    if(value)docs.push({brand,value})
  }
  if(action==='checkBatch')return {dryRun:true,brands:docs.map(d=>d.brand),at}
  if(!docs.length)return {changed:false}
  for(const doc of docs)await tx.put('stock',doc.brand,doc.value)
  const result={changed:true,brands:docs.map(d=>d.brand),at}
  await tx.put('audit',fingerprint([action,at]).slice(0,32),{action,uid,...result})
  return result
}
module.exports={mapping,batch,validateSnapshot,status}
