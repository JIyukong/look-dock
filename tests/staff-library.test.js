const test=require('node:test')
const assert=require('node:assert/strict')
let config
global.Page=page=>{config=page}
require('../miniprogram/pages/staff/index')
delete global.Page
const tap=dataset=>({currentTarget:{dataset}})
const select=i=>({detail:{value:String(i)}})
function setup(type='搭配'){
  let saved
  const page={...config,data:{...structuredClone(config.data),state:'ready',page:type,
    draft:{brand:'WELOVER',current:'w',waves:[{id:'w',season:'秋冬',number:1,hero:'old'}],looks:[],
      products:[{sku:'A',images:['a','b']},{sku:'B',images:['c']}] }},
    setData(patch){Object.assign(this.data,patch)},
    save:async d=>{saved=d},
    call:async(action,args)=>{
      if(action==='images')return Object.fromEntries(args.files.map(f=>[f,'https://sample/'+f]))
      assert.equal(action,'allocate')
      assert.ok(!args?.count)
      return ['seed']
    }}
  page.edit(tap({type,id:type==='波段'?'w':''}))
  return {page,saved:()=>saved}
}
test('搭配复用两款原图，限制重复及数量，重排后保存文件编号，未关联的图不可提交',async()=>{
  const {page,saved}=setup()
  await page.browsePhotos(select(0))
  page.usePhoto(tap({index:1}))
  page.usePhoto(tap({index:1}))
  assert.equal(page.data.files.length,1)
  page.usePhoto(tap({index:0}))
  await page.browsePhotos(select(1))
  page.usePhoto(tap({index:0}))
  page.movePhoto(tap({index:2}))
  page.values.skus=['A']
  await page.submit()
  assert.match(page.data.error,/关联/)
  assert.equal(saved(),undefined)
  page.values.skus=['A','B']
  await page.submit()
  assert.deepEqual(saved().looks[0].photos,['b','c','a'])
  page.removePhoto(tap({index:1}))
  page.clearFiles()
  assert.equal(page.transfers.done.size,0)
})
test('波段只选一张主图，关闭后迟到的图库不会混入新表单',async()=>{
  const {page,saved}=setup('波段')
  await page.browsePhotos(select(0))
  page.usePhoto(tap({index:1}))
  page.usePhoto(tap({index:0}))
  assert.equal(page.data.files.length,1)
  await page.submit()
  assert.equal(saved().waves[0].hero,'b')
  let resolve
  page.call=()=>new Promise(done=>{resolve=done})
  const delayed=page.browsePhotos(select(1))
  page.close()
  page.edit(tap({type:'搭配'}))
  resolve({c:'https://sample/c'})
  await delayed
  assert.equal(page.data.library,null)
  assert.deepEqual(page.data.files,[])
})
