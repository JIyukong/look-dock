'use strict'
// Isolated test fixture only. Never print or persist the signed URL.
const {connect}=require('./wechat-cloud-test')
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const staged=path.resolve(__dirname,'../output/staging')
const plan=require(staged+'/plan.json')
const sleep=ms=>new Promise(done=>setTimeout(done,ms))
async function probe(){
  const mini=await connect()
  try{
    await sleep(2000)
    for(const brand of ['WELOVER','APECTA']){
      const trend=await mini.evaluate(async brand=>{
        const {result}=await wx.cloud.callFunction({name:'sl2TestOperations',data:{action:'insights',brand,offset:0}})
        return result.ok?result.data.trend.map(row=>row.period):[]
      },brand)
      assert.equal(trend.length,7)
      assert.ok(trend.every((p,i)=>Number.isInteger(p)&&p===trend[0]-i))
    }
    console.log('weekly periods OK for both brands')
    const id=plan.variables.STALL_MEDIA_PREFIX+'WELOVER/00000000-0000-0000-0000-000000000001.png'
    assert.ok(id.includes('/sl2test/WELOVER/'))
    return await mini.evaluate(async id=>{
      const {result}=await wx.cloud.callFunction({name:'sl2TestOperations',data:{action:'images',brand:'WELOVER',files:[id]}})
      return result.ok?result.data[id]:result.code
    },id)
  }finally{mini.disconnect()}
}
async function get(url){
  const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(18000)})
  if(res.ok){
    const bytes=Buffer.from(await res.arrayBuffer())
    assert.ok(bytes.equals(fs.readFileSync(staged+'/WELOVER.png')))
  }else await res.body?.cancel()
  return res.status
}
async function run(){
  const raw=await probe()
  assert.ok(raw?.startsWith('https://'))
  const link=new URL(raw)
  assert.ok(link.pathname.endsWith('/sl2test/WELOVER/00000000-0000-0000-0000-000000000001.png'))
  assert.ok(link.search)
  const initial=Date.now()
  const ok=await get(link)
  const plain=await get(link.origin+link.pathname)
  const record={initial,ok,plain,weeklyBrands:2}
  const log=path.resolve(staged,'../media-check-'+initial+'.json')
  fs.writeFileSync(log,JSON.stringify(record))
  console.log('test PNG initial',ok,'unsigned',plain)
  assert.equal(ok,200)
  assert.ok([401,403,404].includes(plain))
  await sleep(Math.max(1,initial+635000-Date.now()))
  const end=await get(link)
  fs.writeFileSync(log,JSON.stringify({...record,end,elapsed:Date.now()-initial}))
  console.log('signed request age seconds',Math.round((Date.now()-initial)/1000),'status',end)
  assert.ok([401,403,404].includes(end))
}
setTimeout(()=>process.exit(3),750000)
run().then(()=>process.exit(0),err=>{console.error('media verification failed',err.name,err.code||err.cause?.code||'unknown',err.stack?.split('\n').find(l=>l.includes('at ')&&l.includes('signed-media-test.js'))?.match(/:\d+:\d+/)?.[0]);process.exit(1)})
