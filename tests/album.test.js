const test=require('node:test')
const assert=require('node:assert/strict')
let config
global.Page=p=>{config=p}
require('../miniprogram/pages/showroom/index')

function setup(){
  const saved=[],notices=[],downloads=[]
  const page={...config,data:{...structuredClone(config.data),stage:'ready',page:'报单图片',
    report:{id:'sample'},sheets:['1','2','3'],savedSheets:0,
    detail:{sku:'A',images:['one','two']},photoState:'ready'},
    setData(values){Object.assign(this.data,values)},
    request:async()=>[page.data.detail]}
  global.wx={
    getSetting:o=>o.success({authSetting:{'scope.writePhotosAlbum':true}}),
    showToast:o=>notices.push(o.title),showLoading(){},hideLoading(){},
    downloadFile:o=>{downloads.push(o.url);o.success({statusCode:200,tempFilePath:o.url})},
    saveImageToPhotosAlbum:o=>{saved.push(o.filePath);o.success()}
  }
  return {page,saved,notices,downloads}
}
test('原图下载中收到撤权，停止写相册和后续下载，不回填选图',async()=>{
  const {page,saved,downloads,notices}=setup()
  const download=wx.downloadFile
  wx.downloadFile=o=>{page.failed({code:'REVOKED',message:'已撤销'});download(o)}
  await page.originals({currentTarget:{dataset:{id:'all'}}})
  assert.deepEqual(saved,[])
  assert.deepEqual(downloads,['one'])
  assert.deepEqual(page.data.checkedImages,[])
  assert.deepEqual(notices,[])
  assert.equal(page.busy,false)
})
test('退出页面后到达的相册授权不能启动报单保存',async()=>{
  const {page,saved,notices}=setup()
  const setting=wx.getSetting
  wx.getSetting=o=>{page.onUnload();setting(o)}
  await page.saveImage()
  assert.deepEqual(saved,[])
  assert.deepEqual(notices,[])
})
test('长报单中途拒绝后去设置恢复权限，继续保存剩余两张',async()=>{
  const {page,saved}=setup()
  const save=wx.saveImageToPhotosAlbum
  wx.saveImageToPhotosAlbum=o=>o.filePath==='2'?o.fail():save(o)
  await page.saveImage()
  wx.saveImageToPhotosAlbum=save
  wx.getSetting=o=>o.success({authSetting:{'scope.writePhotosAlbum':false}})
  wx.showModal=o=>o.success({confirm:false})
  await page.saveImage()
  assert.deepEqual(saved,['1'])
  assert.equal(page.data.savedSheets,1)
  wx.showModal=o=>o.success({confirm:true})
  wx.openSetting=o=>o.success({authSetting:{'scope.writePhotosAlbum':true}})
  await page.saveImage()
  assert.deepEqual(saved,['1','2','3'])
  assert.equal(page.data.savedSheets,0)
})

test('同款画廊加载结束替换详情，继续保存已选图片，按最新顺序更新勾选',async()=>{
  const {page,saved}=setup()
  page.data.downloads=[{sku:'A',key:'one'}]
  page.request=async()=>{
    page.data.detail={sku:'A',images:['one','two','three']}
    return [page.data.detail]
  }
  await page.originals({currentTarget:{dataset:{id:'selected'}}})
  assert.deepEqual(saved,['one'])
  assert.deepEqual(page.data.checkedImages,[false,false,false])
  assert.deepEqual(page.data.downloads,[])
})
