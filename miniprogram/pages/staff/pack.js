'use strict'
// Only the flat, stored ZIP format emitted by tools/pack_materials.py.
// Never extract arbitrary paths. A single checked image is staged per upload.
const table=Array.from({length:256},(_,n)=>{
  for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0)
  return n
})
function crc(bytes){
  let n=-1
  for(let i=0;i<bytes.length;i++)n=table[(n^bytes[i])&255]^(n>>>8)
  return (n^-1)>>>0
}
function check(ok,message='请使用完整的 StallLook 录款包'){
  if(!ok)throw Error(message)
}
function ascii(bytes){
  let text=''
  for(let i=0;i<bytes.length;i++){
    check(bytes[i]>=32&&bytes[i]<127)
    text+=String.fromCharCode(bytes[i])
  }
  return text
}
function io(fs,method,options){
  return new Promise((success,fail)=>fs[method]({...options,success,fail}))
}
async function read(fs,filePath,position,length){
  const r=await io(fs,'readFile',{filePath,position,length})
  // 微信的文件系统可能在另一个 JS 上下文中创建 ArrayBuffer。
  const bytes=new Uint8Array(r.data)
  check(bytes.byteLength===length,'录款包读取不完整，请重新下载')
  return bytes
}
async function openPack(fs,file,brand,test){
  check(file?.path&&Number.isSafeInteger(file.size)&&file.size>52&&file.size<=80*1024*1024)
  const get=(at,length)=>read(fs,file.path,at,length)
  const end=new DataView((await get(file.size-22,22)).buffer)
  const count=end.getUint16(10,true),last=end.getUint32(16,true)
  check(end.getUint32(0,true)===0x06054b50&&end.getUint16(20,true)===0&&count>=2&&count<=101)
  check(last+end.getUint32(12,true)===file.size-22)
  let pos=0,rows
  const files=[]
  for(let i=0;i<count;i++){
    const h=new DataView((await get(pos,30)).buffer)
    const n=h.getUint16(26,true),size=h.getUint32(18,true),checksum=h.getUint32(14,true)
    check(h.getUint32(0,true)===0x04034b50&&h.getUint32(6,true)===0&&h.getUint16(28,true)===0)
    check(size===h.getUint32(22,true)&&size>0&&n>0&&n<64&&pos+30+n+size<=last)
    const name=ascii(await get(pos+30,n))
    pos+=30+n
    if(!i){
      check(name==='stalllook.json'&&size<=65536)
      const bytes=await get(pos,size)
      check(crc(bytes)===checksum)
      const meta=JSON.parse(ascii(bytes))
      check(meta.format==='StallLook/1'&&meta.count===count-1&&typeof meta.rows==='string')
      check(meta.brand===brand,'录款包与当前品牌不同，请先切换品牌')
      check(meta.test===test,test?'隔离环境只接受测试包':'正式环境不接收测试包')
      rows=meta.rows
    }else{
      check(size<=12*1024*1024&&/^[A-Za-z0-9_-]{1,40}@[1-9]\d?\.(jpg|png|webp)$/.test(name))
      files.push({name,size,position:pos,checksum})
    }
    pos+=size
  }
  check(pos===last)
  return {rows,files}
}
async function imageBytes(fs,path,file){
  const bytes=await read(fs,path,file.position,file.size)
  check(crc(bytes)===file.checksum,'图片内容损坏，请重新选包')
  const ext=file.name.split('.').pop()
  const signature=ext==='jpg'?[255,216,255]:ext==='png'?[137,80,78,71,13,10,26,10]:[82,73,70,70]
  check(signature.every((n,i)=>bytes[i]===n)&&
    (ext!=='webp'||String.fromCharCode(...bytes.slice(8,12))==='WEBP'),'图片格式和文件名不符')
  return bytes.buffer
}
const active=new Set()
function clearStaged(fs,root){
  // Only temporary copies with our server-issued photo ID. Never touch a selected ZIP.
  try{
    for(const name of fs.readdirSync(root)){
      if(!/^stalllook-[a-f0-9]{32}\.(jpg|png|webp)$/.test(name))continue
      const target=root+'/'+name
      if(!active.has(target))fs.unlinkSync(target)
    }
  }catch{throw Error('未能清理上次录款的临时图片，请重新打开录款页面')}
}
async function stagePhoto(fs,source,file,target,upload){
  const data=await imageBytes(fs,source,file)
  check(!active.has(target),'图片正在上传，请勿重复操作')
  active.add(target)
  try{
    await io(fs,'writeFile',{filePath:target,data})
    return await upload(target)
  }finally{
    try{await io(fs,'unlink',{filePath:target})}
    catch{
      try{fs.unlinkSync(target)}catch{} // Retry during the next pack selection after an interrupted write.
    }finally{active.delete(target)}
  }
}
module.exports={openPack,imageBytes,stagePhoto,clearStaged}
