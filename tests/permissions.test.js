const test=require('node:test')
const assert=require('node:assert/strict')
const {memory,form,now}=require('./fixture')
const {staffRequest}=require('../operations/actions')
const {handle,userKey}=require('../cloudfunctions/stallShowroom/service')

function setup(){
  const db=memory()
  db.put('staff','admin',{uid:'desk',active:true,expires:now+31*86400000})
  db.put('staff','ops',{active:true,roles:['edit'],expires:now+31*86400000})
  const run=(action,opts={},time=now,uid='desk')=>staffRequest(db,uid,{action,...opts},time)
  const join=(code,time=now)=>handle(db,'user',{...form,code},time)
  return {db,run,join}
}
test('邀请码有期限、仅展示一次，撤销未使用码不会开通或撤销已登记客户',async()=>{
  const {db,run,join}=setup()
  const issue=await run('invite')
  const temp=await run('invite',{test:true})
  assert.equal(issue.expires,now+7*86400000)
  assert.equal(temp.expires,now+30*60000)
  const rows=await run('invites')
  assert.ok(!JSON.stringify(rows).includes(issue.code))
  assert.equal(rows.rows.find(r=>r.id===issue.id).tail,issue.code.slice(-4))
  await assert.rejects(run('cancelInvite',{id:issue.id},now,'ops'),/权限不足/)
  await run('cancelInvite',{id:issue.id})
  await assert.rejects(join(issue.code),/无效/)
  await assert.rejects(join(temp.code,temp.expires),/无效/)
  const list=await run('invites',{},temp.expires)
  assert.equal(list.rows.find(r=>r.id===temp.id).state,'已过期')
  assert.equal(list.rows.find(r=>r.id===issue.id).state,'已作废')
  assert.equal(db.get('customers',userKey('user')),undefined)
})
test('先用后作废与先作废后使用，两个操作不能同时成功',async()=>{
  for(const first of [true,false]){
    const {db,run,join}=setup()
    const {id,code}=await run('invite')
    const use=()=>join(code),cancel=()=>run('cancelInvite',{id})
    const results=await Promise.allSettled(first?[use(),cancel()]:[cancel(),use()])
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
    assert.equal(!!db.get('customers',userKey('user')),first)
    assert.equal((await run('invites')).rows.find(r=>r.id===id).state,first?'已使用':'已作废')
  }
})
test('手机号按需展示并记录操作，撤权后不能再取号，操作记录不含号码',async()=>{
  const {db,run,join}=setup()
  const {code}=await run('invite')
  await join(code)
  const customer=userKey('user')
  const details=await run('customer',{customer})
  assert.equal(details.phone,'*******0000')
  assert.ok(!JSON.stringify(await run('customers')).includes(form.phone))
  await assert.rejects(run('contact',{customer},now,'ops'),/权限不足/)
  assert.equal((await run('contact',{customer})).phone,form.phone)
  const logs=db.list('audit',{},'at',0,10)
  assert.equal(logs.filter(r=>r.value.action==='contact').length,1)
  assert.ok(!JSON.stringify(logs).includes(form.phone))
  await run('revoke',{customer})
  await assert.rejects(run('contact',{customer}),/已撤权/)
})
test('隔离环境强制测试码与虚构资料，不落库输入的手机号或姓名',async()=>{
  const {db,run}=setup()
  db.temporary=true
  db.testProfile={surname:'测试',city:'测试城市',phone:'13800000000',kind:'实体店'}
  const {code,test:flag}=await run('invite',{test:false})
  assert.equal(flag,true)
  await handle(db,'demo',{...form,phone:'13900000001',surname:'虚构案例',code},now)
  const saved=db.get('customers',userKey('demo'))
  assert.equal(saved.test,true)
  assert.equal(saved.phone,'13800000000')
  assert.equal(saved.surname,'测试')
  const session=await handle(db,'next',{action:'session'},now)
  assert.equal(session.sandbox,true)
  const invite=await run('invite')
  await assert.rejects(handle(db,'next',{action:'register',code:invite.code},now),/同意/)
  await handle(db,'next',{action:'register',code:invite.code,consent:true},now)
  assert.equal(db.get('customers',userKey('next')).test,true)
})

test('登记冲突自动复核一次，其他操作和一般网络错误不重放',async()=>{
  const store=memory()
  const conflict=Object.assign(Error('transaction conflict'),{errCode:-501001})
  const transaction=store.transaction
  let calls=0
  store.transaction=async fn=>{
    if(++calls===1){
      await handle({...store,transaction},'winner',form,now)
      throw conflict
    }
    return transaction(fn)
  }
  await assert.rejects(handle(store,'second',form,now),/已使用/)
  assert.equal(calls,2)
  assert.equal(store.get('customers',userKey('second')),undefined)
  store.transaction=async()=>{calls++;throw conflict}
  calls=0
  await assert.rejects(handle(store,'second',form,now),/conflict/)
  assert.equal(calls,2)
  calls=0
  await assert.rejects(handle(store,'winner',{action:'report',brand:'WELOVER'},now),/conflict/)
  assert.equal(calls,1)
  calls=0
  store.transaction=async()=>{calls++;throw Object.assign(Error('connection lost'),{errCode:-501001})}
  await assert.rejects(handle(store,'second',form,now),/connection lost/)
  assert.equal(calls,1)
})

test('仅店主确认后可更正客户资料，防止覆盖，日志只留变更字段，撤权不能借此重开',async()=>{
  const {db,run,join}=setup()
  await join((await run('invite')).code)
  const customer=userKey('user'),old=db.get('customers',customer)
  const details=()=>run('customer',{customer})
  const version=(await details()).profileVersion
  const change={customer,version,confirm:true,patch:{city:'新城市'}}
  await assert.rejects(run('correctCustomer',change,now,'ops'),/权限不足/)
  const before=db.list('audit',{},'at',0,50).length
  for(const patch of [{phone:'111'},{city:' '},{active:true},{kind:'其他'},{test:true},{joined:now},{},null]){
    await assert.rejects(run('correctCustomer',{...change,patch}))
  }
  await assert.rejects(run('correctCustomer',{...change,confirm:false}),/确认/)
  assert.deepEqual(db.get('customers',customer),old)
  assert.equal(db.list('audit',{},'at',0,50).length,before)
  const response=await run('correctCustomer',change)
  assert.equal(response.changed,true)
  assert.ok(!JSON.stringify(response).includes(old.phone))
  const current=await details()
  assert.equal(current.city,'新城市')
  assert.equal(current.profileVersion,1)
  assert.deepEqual(db.get('customers',customer),{...old,profileVersion:1,city:'新城市'})
  await assert.rejects(run('correctCustomer',change),/刷新/)
  const phone='13900001234'
  await run('correctCustomer',{...change,version:1,patch:{phone}})
  assert.equal((await details()).phone,'*******1234')
  const logs=db.list('audit',{},'at',0,50).filter(r=>r.value.action==='correctCustomer')
  assert.equal(logs.length,2)
  assert.deepEqual(logs.map(r=>r.value.fields).flat().sort(),['city','phone'])
  for(const raw of [phone,old.phone,'新城市'])assert.ok(!JSON.stringify(logs).includes(raw))
  db.temporary=true
  await assert.rejects(run('correctCustomer',{...change,version:2}),/隔离/)
  db.temporary=false
  await run('revoke',{customer})
  await assert.rejects(run('correctCustomer',{...change,version:2}),/撤权/)
})
