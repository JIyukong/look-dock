'use strict'
// Runs only on the named test bundle. No credentials in files or command arguments.
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const automator=require('../operations/node_modules/miniprogram-automator')
const trial=process.env.STALL_DEVICE_TRIAL
if(trial)assert.match(trial,/^experience-[A-Za-z0-9_-]{6}$/)
const projectPath=path.resolve(__dirname,'../output',trial?'device-preview/'+trial:'staging')
const plan=require('../output/staging/plan.json')
const cliPath=path.join(process.env['ProgramFiles(x86)'],'Tencent/微信web开发者工具/cli.bat')
// Keep the owner-preview IDE instance separate from the regular customer session.
const port=trial?9422:9428
async function connect(){
  assert.equal(plan.namespace,'sl2test_')
  assert.equal(require(projectPath+'/miniprogram/environment'),plan.env)
  const code=fs.readFileSync(path.join(projectPath,'miniprogram/pages/showroom/index.js'),'utf8')
  assert.ok(code.includes("name:'sl2TestShowroom'")&&!code.includes("name:'stallShowroom'"))
  assert.equal(code.includes('ownerPreview:true'),!!trial)
  const cli=require('node:child_process').spawnSync('powershell.exe',['-NoProfile','-Command',
    '& $env:WX_CLI auto --project $env:WX_PROJECT --auto-port '+port+'; exit $LASTEXITCODE'],
    {env:{...process.env,WX_CLI:cliPath,WX_PROJECT:projectPath},windowsHide:true,encoding:'utf8',timeout:40000})
  if(cli.status!==0)throw Error(cli.stderr.slice(0,350))
  for(let i=0;i<25;i++){
    try{return await automator.connect({wsEndpoint:'ws://127.0.0.1:'+port})}
    catch(e){if(i===24)throw e;await new Promise(r=>setTimeout(r,800))}
  }
}
async function run(){
  const mini=await connect()
  const errors=[]
  mini.on('exception',()=>errors.push('exception'))
  try{
    const page=await mini.currentPage()
    const wait=async(fn,what)=>{
      for(let i=0;i<45;i++){if(await fn())return;await page.waitFor(350)}
      throw Error(what+' timed out: '+await page.data('stage')+' '+(await page.data('message')||''))
    }
    await wait(async()=>['invite','ready','error'].includes(await page.data('stage')),'session')
    let stage=await page.data('stage')
    console.log('session',stage,await page.data('message'))
    const rpc=async(action,params={},brand='WELOVER',name='sl2TestShowroom')=>{
      const r=await mini.evaluate(async(name,data)=>{
        try{
          const result=(await wx.cloud.callFunction({name,data})).result
          return result
        }catch(err){return {ok:false,code:'SDK',message:String(err.errMsg).slice(0,130)}}
      },name,{...(trial&&name==='sl2TestShowroom'?{ownerPreview:true}:{}),...params,action,brand})
      if(!r)throw Error('No RPC result')
      return r
    }
    const denied=await rpc('session',{},'WELOVER','sl2TestOperations')
    if(process.env.STALL_EXPECT_SHOWROOM_HOLD==='1'){
      assert.equal(stage,'error')
      assert.match(await page.data('message'),/维护中/)
      assert.equal(denied.code,'DENIED')
      for(const brand of ['WELOVER','APECTA']){
        for(const action of ['session','browse','select','history','report'])
          assert.equal((await rpc(action,{showroomPaused:false},brand)).code,'MAINTENANCE')
      }
      console.log('Both showroom brands paused, admin remains access controlled')
      return
    }
    if(process.env.STALL_EXPECT_MAINTENANCE==='1'){
      assert.equal(denied.code,'MAINTENANCE')
      assert.equal(stage,'error')
      assert.match(await page.data('message'),/维护中/)
      for(const brand of ['WELOVER','APECTA']){
        for(const action of ['browse','report','select','history'])
          assert.equal((await rpc(action,{paused:false},brand)).code,'MAINTENANCE')
        for(const action of ['allocate','batch','publish'])
          assert.equal((await rpc(action,{paused:false},brand,'sl2TestOperations')).code,'MAINTENANCE')
      }
      console.log('Both isolated cloud functions under maintenance for both brands')
      return
    }
    assert.ok(!denied.ok&&['LOGIN','DENIED'].includes(denied.code),denied.code)
    console.log('staff access refused',denied.code)
    const direct=await mini.evaluate(async()=>{
      try{await wx.cloud.database().collection('sl2test_catalog').doc('WELOVER').get();return 'read'}
      catch(e){return String(e.errCode)+' '+String(e.errMsg).slice(0,145)}
    })
    assert.match(direct,/permission|权限|-502003/i)
    console.log('direct read refused')
    if(trial){
      assert.equal(stage,'ready')
      assert.equal((await rpc('session',{ownerPreview:false})).code,'REVOKED')
      assert.equal(await page.data('administrator'),false)
      console.log('trial only, original access still revoked')
    }
    if(process.env.STALL_EXPECT_REVOKED==='1'){
      assert.equal(stage,'error')
      assert.match(await page.data('message'),/撤销/)
      assert.equal((await page.data('cart')).length,0)
      for(const brand of ['WELOVER','APECTA']){
        for(const action of ['browse','history','register','report','gallery']){
          const response=await rpc(action,{},brand)
          assert.equal(response.code,'REVOKED')
        }
      }
      console.log('both brands refused access after revocation')
      return
    }
    assert.ok(stage==='invite'||stage==='ready')
    if(stage==='invite'){
      const before=await rpc('browse')
      assert.equal(before.code,'LOGIN',before.message)
      const code=fs.readFileSync(0,'utf8').trim()
      assert.match(code,/^[0-9A-F]{12}$/)
      const info={code,surname:'测试',city:'测试城市',phone:'13800000000',kind:'实体店'}
      const bad=await rpc('register',{...info,consent:false})
      assert.equal(bad.code,'INVALID',bad.message)
      const result=await rpc('register',{...info,consent:true})
      assert.equal(result.ok,true,result.message)
      console.log('registration OK')
      await mini.evaluate(()=>{getCurrentPages().slice(-1)[0].start()})
    }
    await wait(async()=>await page.data('stage')==='ready','browse')
    const tap=async(q,i=0)=>{
      const el=(await page.$$(q))[i]
      assert.ok(el,'missing '+q+' '+i)
      await el.tap()
      await page.waitFor(500)
    }
    const capture=async n=>{await mini.screenshot({path:path.resolve(__dirname,'../output/wechat/cloud-'+n+'.png')})}
    await page.waitFor(1200)
    await capture('home')
    assert.equal(await page.data('brand'),'WELOVER')
    const img=await page.data('wave.hero')
    assert.ok(img.startsWith('https://')&&img.includes('/sl2test/WELOVER/'))
    console.log('signed cover OK')
    await tap('.nav view',1)
    await tap('.tile')
    await tap('.primary')
    const input=(await page.$$('.spec input'))[4]
    await input.input('10')
    await page.waitFor(400)
    await tap('.dock .primary')
    await wait(async()=> (await page.data('cart'))?.[0]?.qty===10,'save')
    assert.equal(await page.data('page'),'搭配选款')
    console.log('selection OK')
    await page.waitFor(1000)
    await tap('.nav view',3)
    await tap('.primary')
    await wait(()=>page.data('preview'),'render')
    const report=await page.data('report')
    assert.match(report.confirmation,trial?/预计 8 件|库存待核|确认/:/预计 8 件/)
    await capture('report')
    const history=await rpc('history')
    assert.equal(history.data[0].count,10)
    const other=await rpc('receipt',{id:history.data[0].id},'APECTA')
    assert.equal(other.code,'INVALID')
    const second=await rpc('browse',{},'APECTA')
    assert.ok(second.ok&&second.data.cart.length===0&&second.data.waves[0].hero.includes('/sl2test/APECTA/'))
    assert.equal(errors.length,0)
    console.log('cloud report, history, brand isolation OK')
  }finally{mini.disconnect()}
}
module.exports={connect}
if(require.main===module){
  setTimeout(()=>{console.error('Cloud test timed out');process.exit(2)},110000)
  run().then(()=>process.exit(0),e=>{console.error(e.message?.slice(0,260),e.stack?.split('\n').filter(l=>l.includes('wechat-cloud-test.js')).slice(0,2));process.exit(1)})
}
