const test=require('node:test')
const assert=require('node:assert/strict')
let staff
global.Page=p=>{staff=p}
require('../miniprogram/pages/staff/index')
delete global.Page

function setup(){
  const customer={id:'customer',city:'模拟城市',surname:'张',phone:'*******3333',profileVersion:3,canCorrect:true}
  const calls=[],messages=[]
  const page={...staff,data:{...structuredClone(staff.data),customer,state:'ready',contactPhone:'13800003333'},
    setData(patch){Object.assign(this.data,patch)},
    async call(action,params){calls.push([action,params]);return {changed:true}},
    async load(name){assert.equal(name,'客户');this.setData({customer:null})}}
  global.wx={showToast(){},showActionSheet:o=>o.success({tapIndex:3}),
    showModal:o=>{messages.push(o.content);o.success({confirm:true,content:'13900002222'})}}
  return {page,calls,messages}
}
test('店主更正手机号只提交新号，确认页只展示尾号',async()=>{
  const {page,calls,messages}=setup()
  await page.correctCustomer()
  assert.deepEqual(calls,[['correctCustomer',{customer:'customer',version:3,patch:{phone:'13900002222'},confirm:true}]])
  assert.match(messages[1],/2222/)
  assert.doesNotMatch(JSON.stringify([page.data,messages]),/13900002222|13800003333/)
})
test('取消确认或确认期间离开页面均不提交',async()=>{
  for(const hide of [false,true]){
    const {page,calls}=setup()
    wx.showModal=o=>{
      if(o.editable)return o.success({confirm:true,content:'13900002222'})
      if(hide)page.onHide()
      o.success({confirm:hide})
    }
    await page.correctCustomer()
    assert.deepEqual(calls,[])
    assert.equal(page.data.contactPhone,'')
  }
})
test('查看电话后切后台再返回，早先的请求不能重新显示完整号码',async()=>{
  const {page}=setup()
  let resolve
  page.call=()=>new Promise(done=>{resolve=done})
  page.resume=()=>{}
  page.contact()
  page.onHide()
  page.onShow()
  resolve({phone:'13800003333'})
  await new Promise(done=>setImmediate(done))
  assert.equal(page.data.contactPhone,'')
})
