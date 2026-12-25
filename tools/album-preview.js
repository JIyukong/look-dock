'use strict'
// Local-only device rehearsal. No cloud SDK, admin binding, registration or business files.
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {verify}=require('./candidate')
const root=path.resolve(__dirname,'..')
const name=process.argv[2]
assert.match(name,/^rc-[A-Za-z0-9_-]{6}$/)
const candidate=path.join(root,'output/candidates',name)
verify(candidate)
const base=path.join(root,'output/device-preview')
fs.mkdirSync(base,{recursive:true})
const dir=fs.mkdtempSync(path.join(base,'album-'))
const mini=path.join(dir,'miniprogram')
const target=path.join(mini,'pages/showroom')
fs.mkdirSync(target,{recursive:true})
const read=f=>fs.readFileSync(path.join(candidate,'miniprogram/pages/showroom',f),'utf8')
const config=JSON.parse(fs.readFileSync(path.join(candidate,'project.config.json'),'utf8'))
delete config.cloudfunctionRoot
config.projectname='StallLook 模拟报单 · 仅验收'
assert.equal(config.miniprogramRoot,'miniprogram/')
fs.writeFileSync(path.join(dir,'project.config.json'),JSON.stringify(config,null,2))
fs.writeFileSync(path.join(mini,'app.js'),'App({errors:[],onError(e){this.errors.push(String(e).slice(0,300))}})')
fs.writeFileSync(path.join(target,'index.json'),'{"usingComponents":{}}')
fs.writeFileSync(path.join(mini,'app.json'),JSON.stringify({pages:['pages/showroom/index'],lazyCodeLoading:'requiredComponents',
  window:{navigationBarTitleText:'模拟报单 · 仅验收',navigationBarBackgroundColor:'#ffffff',navigationBarTextStyle:'black'},style:'v2'}))
for(const f of ['download.js','report.js','index.wxss'])fs.writeFileSync(path.join(target,f),read(f))
const files=[
  ['00123@1.png','a95a701dae3288aa61a9b2aefc4f1ca15274c873b10d1196d16f45bba48a945d'],
  ['00123@2.png','49ea508882ceb3e01d20de1e81737169408c9f0b1b311f3226b1982ae0d75474'],
  ['T207@1.png','a9d084edbddf09e377038889bc8fabf7441e41a32eb2c88d2fbeb3c6afdca217']
]
files.forEach(([file,hash],i)=>{
  const bytes=fs.readFileSync(path.join(root,'output/device-test/numbered',file))
  assert.equal(createHash('sha256').update(bytes).digest('hex'),hash)
  fs.writeFileSync(path.join(mini,'sample'+i+'.png'),bytes)
})
function section(source,start,end){
  const a=source.indexOf(start),b=source.indexOf(end,a+1)
  assert.ok(a>=0&&b>a)
  return source.slice(a,b)
}
const source=read('index.js')
const page=section(source,'const renderReport=','const brands=')+
  section(source,'const toast=','const bySku=')+`
Page({
  data:{page:'报单图片',sheet:0,sheets:[],preview:'',savedSheets:0,drawing:true},
  onReady(){
    const rows=Array.from({length:207},(_,i)=>({
      image:'/sample'+Math.floor(i/3)%3+'.png',sku:'TEST'+(101+Math.floor(i/9)),
      color:['绿','棕','蓝'][Math.floor(i/3)%3],hex:['#446c46','#885432','#375ca6'][Math.floor(i/3)%3],
      size:['S','M','L'][i%3],qty:1
    }))
    this.setData({report:{brand:'WELOVER',rows}},()=>this.draw())
  },
  retryReport(){this.draw()},
`+section(source,'  onUnload(){','  async renew(')+section(source,'  draw(){','  toggleImage(')+'})'
assert.ok(page.includes('wx.saveImageToPhotosAlbum('))
assert.doesNotMatch(page,/wx\.cloud|wx\.request|testSheet|mockWxMethod/)
fs.writeFileSync(path.join(target,'index.js'),page)
const body=section(read('index.wxml'),'<canvas id="receipt"','<view class="muted">报单仅记录意向')
  .replace('请一起发给档口。','每张都有页码。')
assert.doesNotMatch(body,/发给档口/)
fs.writeFileSync(path.join(target,'index.wxml'),`<view style="padding:30rpx">
  <view class="bold">模拟商品 · 23 款 207 件</view>
  <view class="muted">请保存后检查相册中的三张图。最后一张底部应显示整单合计。无需转发。</view>
  ${body}</view>`)
console.log(path.basename(dir))

async function check(){
  const automator=require('../operations/node_modules/miniprogram-automator')
  const port=require('node:crypto').randomInt(22000,30000)
  const cliPath=path.join(process.env['ProgramFiles(x86)'],'Tencent/微信web开发者工具/cli.bat')
  console.log('IDE port',port)
  const cli=require('node:child_process').spawnSync('powershell.exe',['-NoProfile','-Command',
    '& $env:WX_CLI auto --project $env:WX_PROJECT --auto-port '+port+'; exit $LASTEXITCODE'],
    {env:{...process.env,WX_CLI:cliPath,WX_PROJECT:dir},windowsHide:true,encoding:'utf8',timeout:90000})
  assert.equal(cli.status,0,cli.stderr?.slice(0,250))
  let miniApp
  for(let i=0;i<25&&!miniApp;i++){
    try{miniApp=await automator.connect({wsEndpoint:'ws://127.0.0.1:'+port})}
    catch(e){if(i===24)throw e;await new Promise(r=>setTimeout(r,800))}
  }
  try{
    await new Promise(r=>setTimeout(r,3000))
    assert.deepEqual(await miniApp.evaluate(()=>getApp().errors),[])
    let p
    for(let i=0;i<25&&!p;i++){
      await new Promise(r=>setTimeout(r,500))
      try{p=await miniApp.currentPage()}catch(e){if(i===24)throw e}
    }
    assert.equal(p.path,'pages/showroom/index')
    for(let i=0;i<70&&!(await p.data('preview'));i++)await p.waitFor(400)
    const sheets=await p.data('sheets')
    assert.equal(new Set(sheets).size,3)
    assert.match(await (await p.$('.primary')).text(),/保存全部 3 张/)
    const evidence=path.join(base,path.basename(dir)+'-evidence')
    fs.mkdirSync(evidence)
    for(let i=0;i<3;i++){
      if(i){await (await p.$$('.sheet-nav text'))[2].tap();await p.waitFor(400)}
      assert.equal(await p.data('preview'),sheets[i])
      const png=Buffer.from(await miniApp.evaluate(()=>wx.getFileSystemManager().readFileSync(
        getCurrentPages()[0].data.preview,'base64')),'base64')
      assert.equal(png.readUInt32BE(16),900)
      assert.equal(png.readUInt32BE(20),i===2?7777:7758)
      fs.writeFileSync(path.join(evidence,'sheet-'+(i+1)+'.png'),png)
    }
    await miniApp.screenshot({path:path.join(evidence,'preview.png')})
    assert.deepEqual(await miniApp.evaluate(()=>getApp().errors),[])
    console.log('Three local PNGs verified. No album writes requested.')
  }finally{miniApp.disconnect()}
}
if(process.argv.includes('--check')){
  setTimeout(()=>process.exit(2),160000)
  check().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)})
}
