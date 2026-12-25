const test=require('node:test')
const assert=require('node:assert/strict')
const {checkMaintenance}=require('../cloudfunctions/stallShowroom/domain')
let showroom,staff
global.Page=c=>{showroom=c}
require('../miniprogram/pages/showroom/index')
global.Page=c=>{staff=c}
require('../miniprogram/pages/staff/index')
delete global.Page
const pause={code:'MAINTENANCE',message:'展厅维护中，请稍后重试'}
function page(config,data){
  return {...config,data:{...structuredClone(config.data),stage:'ready',...data},
    setData(patch){Object.assign(this.data,patch)}}
}
test('只暂停展厅时可修稿，全站维护优先，非法值不允许客户访问',async()=>{
  for(const value of [{paused:false,showroomPaused:true},{paused:false,showroomPaused:'false'},
      {paused:false,showroomPaused:null},{paused:true,showroomPaused:false}]){
    const tx={collection:()=>({doc:()=>({get:async()=>({data:{value}})})})}
    await assert.rejects(checkMaintenance(tx,'sl2test_','showroom'),{code:'MAINTENANCE'})
    if(value.paused)await assert.rejects(checkMaintenance(tx,'sl2test_'),{code:'MAINTENANCE'})
    else await checkMaintenance(tx,'sl2test_')
  }
})
test('维护期间清除客户旧价格和报单，迟到请求不能恢复旧历史，重试重新核对身份',async()=>{
  const p=page(showroom,{cart:[{}],history:[{}],report:{},preview:'saved-image',sheets:['a'],detail:{price:88},items:[{}]})
  let done
  global.getApp=()=>({ready:true})
  global.wx={showToast(){},cloud:{callFunction:()=>new Promise(resolve=>{done=resolve})}}
  const old=p.request('history')
  p.registration={phone:'sample'}
  p.failed(pause)
  done({result:{ok:true,data:['stale']}})
  await assert.rejects(old,{code:'EXPIRED'})
  assert.equal(p.data.stage,'error')
  assert.equal(p.data.detail,null)
  assert.equal(p.data.report,null)
  assert.equal(p.registration,null)
  for(const k of ['history','cart','items','sheets'])assert.deepEqual(p.data[k],[])
  wx.cloud.callFunction=async()=>({result:{ok:true,data:{registered:false}}})
  await p.start()
  assert.equal(p.data.stage,'invite')
})
test('全站维护清空管理员草稿、原图和联系方式',async()=>{
  const p=page(staff,{state:'ready',customer:{},draft:{},files:[{}],contactPhone:'sample'})
  global.wx={showToast(){}}
  await p.run(async()=>{throw pause})
  assert.equal(p.data.state,'locked')
  assert.equal(p.data.customer,null)
  assert.equal(p.data.draft,null)
  assert.equal(p.data.contactPhone,'')
  assert.deepEqual(p.data.files,[])
})
