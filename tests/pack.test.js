'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const {openPack,imageBytes,clearStaged,stagePhoto}=require('../miniprogram/pages/staff/pack')
const zip=execFileSync('python',['-c',`
import zipfile,io,sys,json
data=io.BytesIO()
with zipfile.ZipFile(data,'w') as z:
 z.writestr('stalllook.json',json.dumps(dict(format='StallLook/1',brand='WELOVER',test=True,count=2,rows='00123\\tTop\\tT\\t10\\tBlue\\t#FFFFFF\\tM')))
 for i in [1,2]:z.writestr('00123@%s.png'%i,bytes([137,80,78,71,13,10,26,10,i]))
sys.stdout.buffer.write(data.getvalue())
`])
const file={path:'local',size:zip.length}
function mock(bytes){
  const disk=new Map()
  return {disk,readdirSync:()=>[...disk.keys()].map(k=>k.split('/').pop()),unlinkSync:path=>disk.delete(path),
    readFile:({position,length,success})=>success({data:Uint8Array.from(bytes.subarray(position,position+length)).buffer}),
    writeFile:({filePath,data,success})=>{disk.set(filePath,data);success()},
    unlink:({filePath,success})=>{disk.delete(filePath);success()}}
}
test('录款包隔离环境、品牌、压缩方式、残缺与图片损坏',async()=>{
  const fs=mock(zip)
  await assert.rejects(openPack(fs,file,'WELOVER',false),/正式环境/)
  await assert.rejects(openPack(fs,file,'APECTA',true),/品牌/)
  await assert.rejects(openPack(fs,{...file,size:file.size-1},'WELOVER',true))
  const deflated=Buffer.from(zip)
  deflated[8]=8
  await assert.rejects(openPack(mock(deflated),file,'WELOVER',true))
  const pack=await openPack(fs,file,'WELOVER',true)
  const broken=Buffer.from(zip)
  broken[pack.files[0].position+8]++
  await assert.rejects(imageBytes(mock(broken),'local',pack.files[0]),/损坏/)
})

test('微信文件接口在不同 JS 上下文返回二进制，仍按实际长度验包',async()=>{
  const vm=require('node:vm')
  const fs={readFile({position,length,success}){
    const data=vm.runInNewContext('Uint8Array.from(input).buffer',{input:zip.subarray(position,position+length)})
    assert.equal(data instanceof ArrayBuffer,false)
    success({data})
  }}
  const pack=await openPack(fs,file,'WELOVER',true)
  assert.equal(pack.files.length,2)
  assert.equal((await imageBytes(fs,file.path,pack.files[0])).byteLength,9)
})

test('意外退出后仅回收专用暂存图片，保留上传中的图片及其他文件',async()=>{
  const fs=mock(zip),pack=await openPack(fs,file,'WELOVER',true)
  const stale='/private/stalllook-'+('a'.repeat(32))+'.jpg',target=stale.replace('.jpg','.png')
  const other=[target+'.zip','/private/other.png','/private/stalllook-1.png']
  for(const name of [...other,stale])fs.disk.set(name,'test')
  fs.unlink=({fail})=>fail()
  await stagePhoto(fs,file.path,pack.files[0],target,async()=>{
    clearStaged(fs,'/private')
    assert.ok(fs.disk.has(target))
    assert.ok(!fs.disk.has(stale))
  })
  assert.deepEqual([...fs.disk.keys()],other)
})

test('模拟微信选包、中断重试、清除临时文件和包状态',async t=>{
  const fs=mock(zip),sent=[]
  let page,selected,saved,serial=0
  global.Page=p=>{page=p}
  global.wx={env:{USER_DATA_PATH:'/private'},getFileSystemManager:()=>fs,chooseMessageFile:o=>{selected=o.success},
    showModal:o=>o.success({confirm:true}),showLoading(){},hideLoading(){},showToast(){},
    cloud:{async uploadFile({filePath,cloudPath}){
      sent.push(new Uint8Array(fs.disk.get(filePath))[8])
      if(sent.length===2)throw Error('offline')
      return {fileID:cloudPath}
    }}}
  t.after(()=>{delete global.wx;delete global.Page})
  require('../miniprogram/pages/staff/index')
  page.setData=patch=>Object.assign(page.data,patch)
  page.data.state='ready'
  page.data.test=true
  page.data.draft={brand:'WELOVER',products:[],waves:[{id:'w'}]}
  page.call=async(action,{count=1}={})=>Array.from({length:count},()=>String(++serial))
  page.save=async d=>{saved=d}
  const edit=()=>page.edit({currentTarget:{dataset:{type:'批量录款'}}})
  edit()
  page.pickPack()
  await selected({tempFiles:[file]})
  assert.equal(page.data.files.length,2)
  await page.submit()
  assert.equal(fs.disk.size,0)
  assert.equal(saved,undefined)
  await page.submit()
  assert.equal(fs.disk.size,0)
  assert.deepEqual(sent,[1,2,2])
  assert.equal(saved.products[0].sku,'00123')
  saved=undefined
  page.transfers.done.clear()
  const upload=wx.cloud.uploadFile
  wx.cloud.uploadFile=async options=>{
    const result=await upload(options)
    page.onHide()
    return result
  }
  await page.submit()
  assert.match(page.data.error,/已暂停/)
  assert.equal(saved,undefined)
  assert.equal(fs.disk.size,0)
  assert.deepEqual(sent,[1,2,2,1])
  wx.cloud.uploadFile=upload
  page.hidden=false
  page.data.covered=false
  await page.submit()
  assert.deepEqual(sent,[1,2,2,1,2])
  page.clearFiles()
  assert.equal(page.values.rows,'')
  assert.equal(page.transfers.source,undefined)
  page.pickPack()
  const pending=selected({tempFiles:[file]})
  page.close()
  edit()
  await pending
  assert.equal(page.data.files.length,0)
})
