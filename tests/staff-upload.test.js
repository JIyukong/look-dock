'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const event=dataset=>({currentTarget:{dataset}})
test('批量传图中断只补传失败项，移除再选不沿用旧图，切品牌丢弃迟到回调',async t=>{
  let page,picker,serial=0,saved
  const attempts=[]
  global.Page=definition=>{page=definition}
  global.wx={
    chooseMessageFile:options=>{picker=options.success},
    showModal:options=>options.success({confirm:true}),
    showLoading(){},hideLoading(){},showToast(){},
    cloud:{async uploadFile({cloudPath,filePath}){
      attempts.push(filePath)
      if(attempts.length===2)throw Error('offline')
      return {fileID:cloudPath}
    }}
  }
  t.after(()=>{delete global.Page;delete global.wx})
  require('../miniprogram/pages/staff/index')
  page.setData=patch=>Object.assign(page.data,patch)
  page.call=async(action,{count=1}={})=>{
    assert.equal(action,'allocate')
    return Array.from({length:count},()=>String(++serial))
  }
  page.save=async d=>{saved=d}
  page.data.state='ready'
  page.data.draft={brand:'WELOVER',products:[],waves:[{id:'w'}]}
  const open=()=>page.edit(event({type:'批量录款'}))
  const file=path=>({path,name:path+'@1.png',size:100})
  open()
  page.values.rows=['A','B'].map(s=>s+'\t款\t上衣\t10\t白\t#ffffff\tM').join('\n')
  page.pickFiles()
  picker({tempFiles:[file('A'),file('B')]})
  await page.submit()
  assert.equal(saved,undefined)
  assert.match(page.data.error,/B@1.png.*已传 1 张/)
  await page.submit()
  assert.deepEqual(attempts,['A','B','B'])
  assert.deepEqual(saved.products.map(p=>p.images[0]),['sl2/WELOVER/2.png','sl2/WELOVER/5.png'])
  page.removePhoto(event({index:0}))
  page.pickFiles()
  picker({tempFiles:[file('A')]})
  await page.submit()
  assert.deepEqual(attempts,['A','B','B','A'])
  assert.equal(saved.products[1].images[0],'sl2/WELOVER/5.png')
  page.pickFiles()
  page.close()
  page.data.brand=page.data.draft.brand='APECTA'
  open()
  picker({tempFiles:[file('A')]})
  assert.deepEqual(page.data.files,[])
  assert.equal(page.transfers.done.size,0)
  page.pickFiles()
  picker({tempFiles:[file('A')]})
  assert.match((await page.upload(page.data.files))[0],/^sl2\/APECTA\//)
  page.clearFiles()
  page.pickFiles()
  picker({tempFiles:[]})
  assert.match(page.data.error,/未返回文件/)
  const chat=()=>page.pickFiles(event({source:'chat'}))
  global.wx.getImageInfo=({success})=>success({type:'jpeg'})
  chat()
  await picker({tempFiles:[{path:'anon',size:150}]})
  const key=page.data.files[0].key
  assert.equal(page.data.files[0].name,'')
  await page.submit()
  assert.match(page.data.error,/逐张填写/)
  page.labelPhoto({...event({key}),detail:{value:'00123@1'}})
  assert.equal(page.data.files[0].name,'00123@1.jpg')
  page.values.rows='00123\t款\t上衣\t10\t白\t#ffffff\tM'
  await page.submit()
  assert.equal(saved.products[0].sku,'00123')
  assert.match(saved.products[0].images[0],/^sl2\/APECTA\/\d+.jpg$/)
  chat()
  const pending=picker({tempFiles:[{path:'later',size:100}]})
  page.clearFiles()
  await pending
  assert.equal(page.data.files.length,0)
  page.lock('已停用')
  assert.equal(page.transfers,null)
})
