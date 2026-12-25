const test=require('node:test')
const assert=require('node:assert/strict')
const links=require('../cloudfunctions/stallShowroom/media')
const {saveOriginals}=require('../miniprogram/pages/showroom/download')
test('只对展厅素材签发短时链接，拒绝目录外文件，重复原图只换一次',async()=>{
  const prefix='cloud://env.bucket/sl2/'
  let called=0
  const cloud={getTempFileURL:async({fileList})=>{
    called++
    assert.equal(fileList.length,1)
    assert.equal(fileList[0].maxAge,600)
    return {fileList:[{fileID:prefix+'one',tempFileURL:'https://example.test/1'}]}
  }}
  await assert.rejects(links(cloud,'select',[{image:'cloud://another/file'}],prefix),/目录/)
  assert.equal(called,0)
  const items=await links(cloud,'select',[{image:prefix+'one'},{image:prefix+'one'}],prefix)
  assert.equal(called,1)
  assert.ok(items.every(x=>x.image==='https://example.test/1'))
})
test('隐私授权取消时不申请相册或下载，授权后按顺序执行',async()=>{
  const ops=[]
  global.wx={
    getPrivacySetting:o=>o.success({needAuthorization:true}),
    requirePrivacyAuthorize:o=>{ops.push('privacy');o.fail({})},
    getSetting:o=>{ops.push('album');o.success({authSetting:{'scope.writePhotosAlbum':true}})},
    downloadFile:o=>{ops.push('download');o.success({statusCode:200,tempFilePath:'file'})},
    saveImageToPhotosAlbum:o=>{ops.push('save');o.success({})}
  }
  assert.equal((await saveOriginals(['sample'],()=>{})).denied,true)
  assert.deepEqual(ops,['privacy'])
  ops.length=0
  wx.requirePrivacyAuthorize=o=>{ops.push('privacy');o.success({})}
  assert.deepEqual((await saveOriginals(['sample'],()=>{})).failed,[])
  assert.deepEqual(ops,['privacy','album','download','save'])
})
test('原图保存去重、相册拒绝、部分失败保留重试',async()=>{
  const saved=[]
  global.wx={
    getSetting:o=>o.success({authSetting:{'scope.writePhotosAlbum':false}}),
    showModal:o=>o.success({confirm:false}),
    downloadFile:o=>o.success({statusCode:o.url==='b'?500:200,tempFilePath:o.url}),
    saveImageToPhotosAlbum:o=>{saved.push(o.filePath);o.success()}
  }
  const urls=['a','b','a','c']
  assert.equal((await saveOriginals(urls,()=>{})).denied,true)
  assert.equal(saved.length,0)
  wx.getSetting=o=>o.success({authSetting:{'scope.writePhotosAlbum':true}})
  assert.deepEqual((await saveOriginals(urls,()=>{})).failed,['b'])
  assert.deepEqual(saved,['a','c'])
})
