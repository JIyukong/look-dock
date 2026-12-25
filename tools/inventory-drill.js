'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {execFileSync}=require('node:child_process')
const {sync}=require('../operations/daily')

module.exports=async({mini,page,shot,tap})=>{
  const call=async data=>{
    const result=await mini.evaluate(async data=>{
      return (await wx.cloud.callFunction({name:'sl2TestOperations',data})).result
    },data)
    if(!result.ok)throw Error(result.message)
    return result.data
  }
  const brand='WELOVER'
  const roles=(await call({action:'session'})).roles
  assert.deepEqual(roles,['sync'])
  await assert.rejects(call({action:'customers'}),/权限不足/)
  const start=Date.now(),failure=start-7*60000
  const before=await call({action:'mapping',brand})
  assert.ok(before.at<failure,'wait for newer fixture timestamp')
  assert.equal(before.products.length,4)
  assert.equal(before.products[0].sku,'25195')
  const time=new Date(start+8*3600000)
  assert.ok(time.getUTCHours()>0||time.getUTCMinutes()>10,'Fixture cannot span midnight')
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sl2test-inventory-'))
  const files=[]
  function prepare(){
    const day=execFileSync(process.env.STALL_PYTHON||'python',['-X','utf8','-m','tests.daily_fixture',dir,new Date(start).toISOString()],{encoding:'utf8'}).trim()
    assert.match(day,/^\d{4}-\d{2}-\d{2}$/)
    for(const label of ['商品款号','销售明细','当前库存']){
      const folder=path.join(dir,label,day)
      files.push(path.join(folder,fs.readdirSync(folder)[0]))
    }
  }
  try{
    prepare()
    const preflight=await sync(call,dir)
    assert.equal(preflight.status.dryRun,true)
    assert.equal(preflight.summary.length,2)
    assert.ok(preflight.summary.every(b=>b.confirmed===9&&b.unknown===3))
    const stock=fs.readFileSync(files[2]),stat=fs.statSync(files[2])
    fs.unlinkSync(files[2])
    try{
      await assert.rejects(sync(call,dir,{apply:true,clock:()=>failure}),/缺少今天的当前库存/)
    }finally{
      fs.writeFileSync(files[2],stock,{flag:'wx'})
      fs.utimesSync(files[2],stat.atime,stat.mtime)
    }
    const fault=await call({action:'stockStatus',brand})
    try{
      assert.equal(fault.message,'未收到当天库存表')
      assert.equal(fault.at,before.at)
      assert.equal(fault.pending,12)
      await tap('.bar button')
      assert.equal(await page.data('health.state'),'failed')
      await shot('stock-failed')
    }finally{
      assert.equal((await sync(call,dir,{apply:true})).status.changed,true)
    }
    assert.equal((await sync(call,dir,{apply:true})).status.changed,false)
    await tap('.bar button')
    assert.equal(await page.data('health.pending'),3)
    await tap('.summary button')
    assert.equal((await page.data('rows')).length,1)
    await tap('.row')
    assert.equal(await page.data('stockDetail'),'25195')
    await shot('stock-check')
    for(const b of [brand,'APECTA']){
      const health=await call({action:'stockStatus',brand:b})
      assert.equal(health.state,'ready')
      assert.equal(health.pending,3)
      assert.equal(health.products[0].variants[4].available,2)
      assert.equal(health.products[0].variants[8].available,null)
    }
    console.log('3 synthetic Excel files -> isolated sync role -> failure, recovery, duplicate, UI and both brands OK')
  }finally{
    for(const file of files){
      if(fs.existsSync(file))fs.unlinkSync(file)
      fs.rmdirSync(path.dirname(file))
      fs.rmdirSync(path.dirname(path.dirname(file)))
    }
    if(!fs.readdirSync(dir).length)fs.rmdirSync(dir)
  }
}
