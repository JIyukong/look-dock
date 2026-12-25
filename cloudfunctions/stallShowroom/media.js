'use strict'
const {check}=require('./domain')

// 仅为已授权业务返回值中的文件签发临时地址，不接受客户指定文件路径。
async function attachLinks(cloud,action,value,prefix){
  const targets=[]
  const add=(object,key)=>targets.push([object,key])
  const list=array=>array.forEach((_,i)=>add(array,i))
  if(action==='browse'){
    for(const wave of value.waves)add(wave,'hero')
    for(const look of value.looks)list(look.photos)
    for(const product of value.products)list(product.images)
    for(const line of value.cart)add(line,'image')
  }
  if(action==='select')for(const line of value)add(line,'image')
  if(action==='gallery')for(const product of value)list(product.images)
  if(action==='report'||action==='receipt')for(const line of value.rows)add(line,'image')
  if(!targets.length)return value
  check(typeof prefix==='string' && prefix.startsWith('cloud://') && /\/sl2(test)?\/$/.test(prefix),'素材目录尚未配置')
  const ids=[...new Set(targets.map(([o,k])=>o[k]))]
  check(ids.every(id=>typeof id==='string'&&id.startsWith(prefix)&&!id.includes('..')),'素材不在展厅目录')
  const urls=new Map()
  for(let i=0;i<ids.length;i+=50){
    const {fileList}=await cloud.getTempFileURL({fileList:ids.slice(i,i+50).map(fileID=>({fileID,maxAge:600}))})
    for(const file of fileList){
      if(file.tempFileURL?.startsWith('https://'))urls.set(file.fileID,file.tempFileURL)
    }
  }
  check(ids.every(id=>urls.has(id)),'部分素材暂时无法读取，请重试','MEDIA')
  for(const [o,k] of targets)o[k]=urls.get(o[k])
  return value
}
module.exports=attachLinks
