// Assemble only local test artifacts. Does not deploy or write cloud resources.
'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {execFileSync}=require('node:child_process')
const assert=require('node:assert/strict')
const {publication}=require('../cloudfunctions/stallShowroom/domain')
const {draft}=require('../tests/fixture')
const root=path.resolve(__dirname,'..')
process.chdir(root)
const [env,bucket]=process.argv.slice(2)
assert.ok(/^[a-z][a-z0-9-]+$/.test(env) && /^[a-z0-9-]+$/.test(bucket) && bucket.includes(env))
const output='output/staging'
const config=require('../project.config.json')
config.projectname='StallLook 云端隔离测试'
const prefix='cloud://'+env+'.'+bucket+'/sl2test/'
const client=output+'/miniprogram'
const fn=output+'/cloudfunctions/sl2TestShowroom'
fs.mkdirSync(fn,{recursive:true})
fs.cpSync('miniprogram',client,{recursive:true})
fs.writeFileSync(output+'/project.config.json',JSON.stringify(config,null,2))
fs.writeFileSync(client+'/environment.js','module.exports='+JSON.stringify(env))
const page=client+'/pages/showroom/index.js'
const code=fs.readFileSync(page,'utf8').replace("name:'stallShowroom'","name:'sl2TestShowroom'").replace("name:'stallOperations'","name:'sl2TestOperations'")
assert.ok(code.includes("name:'sl2TestOperations'")&&!code.includes("name:'stallOperations'"))
assert.ok(code.includes("name:'sl2TestShowroom'")&&!code.includes('127.0.0.1'))
fs.writeFileSync(page,code)
const staff=client+'/pages/staff/index.js'
const operations=fs.readFileSync(staff,'utf8').replace("name:'stallOperations'","name:'sl2TestOperations'").replace("folder='sl2'","folder='sl2test'")
assert.ok(operations.includes("name:'sl2TestOperations'")&&operations.includes("folder='sl2test'"))
fs.writeFileSync(staff,operations)
for(const name of ['index.js','service.js','domain.js','media.js','activity.js','package.json','package-lock.json']){
  fs.copyFileSync('cloudfunctions/stallShowroom/'+name,fn+'/'+name)
}
const main=fn+'/index.js'
const isolated=fs.readFileSync(main,'utf8').replace('const store={',
  "const store={\n  testProfile:{surname:'测试',city:'测试城市',phone:'13800000000',kind:'实体店'},")
assert.ok(isolated.includes('testProfile:'))
fs.copyFileSync('tools/owner-preview.js',fn+'/owner-preview.js')
const trial=isolated.replace('const data=await handle(store,identity,event)',`const data=event.ownerPreview===true
      ?await require('./owner-preview')(store,namespace,OPENID,event,handle,require('./service').userKey,require('./domain').check)
      :await handle(store,identity,event)`)
assert.ok(trial.includes('event.ownerPreview===true'))
fs.writeFileSync(main,trial)
execFileSync(process.execPath,['operations/build.js','--stage'],{env:{...process.env,STALL_WEB_ENV:env},stdio:'inherit'})
const plan={env,bucket,namespace:'sl2test_',runtime:'Nodejs20.19',
  collections:['customers','invites','catalog','stock','selections','visits','history','reports','staff','audit','drafts','revisions'].map(t=>'sl2test_'+t),
  functions:['sl2TestShowroom','sl2TestOperations'],
  variables:{STALL_APPID:config.appid,STALL_NAMESPACE:'sl2test_',STALL_MEDIA_PREFIX:prefix}}
const seed={}
for(const name of plan.functions){
  const base=output+'/cloudfunctions/'+name
  assert.ok(fs.readdirSync(base).every(file=>/^[a-z-]+\.(js|json)$/.test(file)))
  const code=fs.readFileSync(base+'/index.js','utf8')
  assert.ok(code.includes('STALL_NAMESPACE'))
}
for(const brand of ['WELOVER','APECTA']){
  const test=draft(brand)
  const image=prefix+brand+'/00000000-0000-0000-0000-000000000001.png'
  test.waves[0].hero=image
  test.looks[0].photos=[image]
  for(const p of test.products){
    p.name='测试样衣'
    p.images=[image]
  }
  seed[brand]={catalog:publication(brand,test,null,Date.now()),draft:{draft:test,version:1,published:1}}
}
fs.writeFileSync(output+'/plan.json',JSON.stringify(plan,null,2))
fs.writeFileSync(output+'/sample.json',JSON.stringify(seed,null,2))
console.log('本地隔离包核对完成',plan.functions.length,'函数',plan.collections.length,'集合。未调用云端。')
