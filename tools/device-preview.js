'use strict'
// Prepare a separate, isolated WeChat preview. Never run the publishing commands here.
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const {verify}=require('./candidate')
const root=path.resolve(__dirname,'..')
const [name,mode]=process.argv.slice(2)
assert.match(name,/^rc-[A-Za-z0-9_-]{6}$/)
assert.ok(['owner','showroom','experience'].includes(mode))
const candidate=path.join(root,'output/candidates',name)
verify(candidate)
const config=JSON.parse(fs.readFileSync(path.join(candidate,'project.config.json'),'utf8'))
const plan=JSON.parse(fs.readFileSync(path.join(root,'output/staging/plan.json'),'utf8'))
const manifest=JSON.parse(fs.readFileSync(path.join(candidate,'manifest.json'),'utf8'))
assert.equal(plan.namespace,'sl2test_')
assert.equal(plan.env,manifest.env)
assert.equal(plan.variables.STALL_APPID,config.appid)
assert.deepEqual(plan.functions,['sl2TestShowroom','sl2TestOperations'])
assert.equal(config.setting.urlCheck,true)
const base=path.join(root,'output/device-preview')
fs.mkdirSync(base,{recursive:true})
const dir=fs.mkdtempSync(path.join(base,mode+'-'))
const mini=path.join(dir,'miniprogram')
fs.cpSync(path.join(candidate,'miniprogram'),mini,{recursive:true})
const read=f=>fs.readFileSync(path.join(mini,f),'utf8')
const write=(f,s)=>fs.writeFileSync(path.join(mini,f),s)
for(const page of ['showroom','staff']){
  const file='pages/'+page+'/index.js'
  const s=read(file).replaceAll("name:'stallShowroom'","name:'sl2TestShowroom'")
    .replaceAll("name:'stallOperations'","name:'sl2TestOperations'").replace("folder='sl2'","folder='sl2test'")
  assert.ok(s.includes("name:'sl2TestOperations'"))
  if(page==='showroom')assert.ok(s.includes("name:'sl2TestShowroom'"))
  else assert.ok(s.includes("folder='sl2test'"))
  write(file,s)
}
for(const entry of fs.readdirSync(mini,{recursive:true,withFileTypes:true})){
  if(!entry.isFile())continue
  const file=path.relative(mini,path.join(entry.parentPath,entry.name))
  assert.doesNotMatch(read(file),/stallOperations|stallShowroom|folder='sl2'|127\.0\.0\.1/)
  assert.ok(fs.readFileSync(path.join(root,'output/staging/miniprogram',file)).equals(fs.readFileSync(path.join(mini,file))),'Staging differs: '+file)
}
if(mode==='experience'){
  const page='pages/showroom/index.js'
  const code=read(page).replace('data:{...params,brand,action}', 'data:{...params,brand,action,ownerPreview:true}')
  assert.ok(code.includes('ownerPreview:true'))
  write(page,code)
  const file='pages/showroom/index.wxml'
  write(file,read(file).replace('<scroll-view scroll-y class="body"', '<view style="font-size:11px;color:#66543a;text-align:center;background:#f8f5ef;padding:4px">客户视角验收 · 虚构商品与库存</view><scroll-view scroll-y class="body"'))
}
if(mode==='owner'){
  const app=JSON.parse(read('app.json'))
  app.pages=['pages/staff/index','pages/showroom/index']
  write('app.json',JSON.stringify(app,null,2))
  const file='pages/staff/index.wxml'
  write(file,read(file).replace('管理后台仅限已绑定的微信使用。首次配置时，请由店主本人核对绑定编号。',
    '首次验收时未绑定是正常的。请复制下方编号，发给当前项目对话。该编号只用于隔离测试。')+
    '\n<navigator class="gate" url="/pages/showroom/index">查看客户入口 〉</navigator>\n')
}
delete config.cloudfunctionRoot
config.projectname='StallLook 隔离验收'
fs.writeFileSync(path.join(dir,'project.config.json'),JSON.stringify(config,null,2))
console.log(path.basename(dir))
