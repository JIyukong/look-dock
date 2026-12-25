'use strict'
const fs=require('node:fs')
const path=require('node:path')
const http=require('node:http')
const assert=require('node:assert/strict')
const automator=require('../operations/node_modules/miniprogram-automator')
const {memory,form,draft}=require('../tests/fixture')
const {handle}=require('../cloudfunctions/stallShowroom/service')
const {publication,brands}=require('../cloudfunctions/stallShowroom/domain')
const root=path.resolve(__dirname,'..')
const bulk=process.argv.includes('--large-pack')?process.argv[process.argv.indexOf('--large-pack')+1]:null
const packTest=process.argv.includes('--pack-test')||!!bulk
const packRoute='/'+require('node:crypto').randomUUID()+'.zip'
let selectedZip,expected,photoBytes
if(bulk){
  const privateDir=fs.realpathSync(path.join(root,'erp/private'))
  selectedZip=fs.realpathSync(bulk)
  assert.ok(selectedZip.startsWith(privateDir+path.sep)&&/^(WELOVER|APECTA)-\d+\.zip$/.test(path.basename(selectedZip)))
  const meta=JSON.parse(require('node:child_process').execFileSync('python',['-X','utf8','-c',
    "import json,sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); m=json.loads(z.read('stalllook.json')); print(json.dumps([m['brand'],list(dict.fromkeys(x.split('\\t')[0] for x in m['rows'].splitlines()[1:])),[[e.filename,e.file_size] for e in z.infolist()[1:]]]))",
    selectedZip],{encoding:'utf8'}))
  expected=meta[1].map(s=>[s,meta[2].filter(([name])=>name.startsWith(s+'@')).length])
  photoBytes=meta[2].map(row=>row[1])
  assert.ok(path.basename(selectedZip).startsWith(meta[0]+'-'))
}
const projectPath=path.join(root,packTest?'output/ide-pack':'output/ide-local')
const autoPort=packTest?9427:9419
const shots=path.join(root,'output/wechat')
const port=4179,base='http://127.0.0.1:'+port
const store=memory()
const material=process.argv.includes('--materials')?require('./material-showroom'):null
const onboarding=process.argv.includes('--onboarding')
const chatPhotos=process.argv.includes('--chat-photos')
let sampleSize
const cliPath=path.join(process.env['ProgramFiles(x86)'],'Tencent/微信web开发者工具/cli.bat')

function buildLocal(){
  fs.mkdirSync(projectPath,{recursive:true})
  fs.mkdirSync(shots,{recursive:true})
  const config=require('../project.config.json')
  delete config.cloudfunctionRoot
  config.setting.urlCheck=false
  config.projectname='StallLook 本机测试 · 禁止上传'
  fs.writeFileSync(path.join(projectPath,'project.config.json'),JSON.stringify(config,null,2))
  const dir=path.join(projectPath,'miniprogram')
  fs.cpSync(path.join(root,'miniprogram'),dir,{recursive:true})
  fs.writeFileSync(path.join(dir,'app.js'),"App({ready:true,errs:[],onError(e){this.errs.push(String(e).slice(0,600))}})")
  const page=path.join(dir,'pages/showroom/index.js')
  const source=fs.readFileSync(page,'utf8')
  assert.ok(source.includes('wx.cloud.callFunction('))
  const local="const local=({data})=>new Promise((resolve,reject)=>wx.request({url:'"+base+"/rpc',method:'POST',data,success:r=>resolve({result:r.data}),fail:reject}))\n"
  // Intercept only the report album write in the local IDE copy. Verify each PNG is still readable.
  const albumStub=`function testSheet({filePath,success,fail}){
    const app=getApp()
    const bytes=wx.getFileSystemManager().readFileSync(filePath)
    if(new Uint8Array(bytes)[0]!==137)throw Error('missing PNG')
    app.albumAttempts.push(filePath)
    if(app.albumAttempts.length===2)fail({errMsg:'saveImageToPhotosAlbum:fail'})
    else success({errMsg:'saveImageToPhotosAlbum:ok'})
  }
`
  assert.ok(source.includes('wx.saveImageToPhotosAlbum('))
  fs.writeFileSync(page,local+albumStub+source.replaceAll('wx.cloud.callFunction(','local(').replace('wx.saveImageToPhotosAlbum(','testSheet('))
  const staff=path.join(dir,'pages/staff/index.js')
  const code=fs.readFileSync(staff,'utf8').replaceAll('wx.cloud.','disabledCloud.')
  if(chatPhotos||packTest){
    let sampleData=''
    if(bulk)sampleSize=fs.statSync(selectedZip).size
    else if(packTest){
      const sample=require('node:child_process').execFileSync('python',['-X','utf8','tools/pack_materials.py','--sample'],{cwd:root,encoding:'utf8'}).trim()
      sampleSize=fs.statSync(path.join(root,sample)).size
      sampleData=fs.readFileSync(path.join(root,sample)).toString('base64')
    }
    fs.copyFileSync(path.join(root,'output/device-test/numbered/00123@1.png'),path.join(dir,'sample.png'))
    if(packTest&&!bulk)for(const [i,name] of ['00123@1.png','00123@2.png','T207@1.png'].entries())
      fs.copyFileSync(path.join(root,'output/device-test/numbered',name),path.join(dir,'mock'+i+'.png'))
    const fake=`const urls={}
      let serial=0,failOnce=${!!bulk}
      const staged=[]
      const disabledCloud={uploadFile:async({filePath,cloudPath})=>{
        const fs=wx.getFileSystemManager()
        const size=fs.readFileSync(filePath).byteLength
        if(size<100)throw Error('empty')
        if(fs.readdirSync(wx.env.USER_DATA_PATH).filter(s=>s.startsWith('stalllook-')).length!==1)throw Error('stale file')
        if(failOnce&&staged.length===1){failOnce=false;throw Error('simulated failure')}
        urls[cloudPath]='/mock'+staged.length+'.png'
        staged.push(size)
        return {fileID:cloudPath}
      }}\n`
    fs.writeFileSync(staff,fake+code.replace('onLoad(){this.retry()}',`onLoad(){
      if(${packTest&&!bulk})wx.getFileSystemManager().writeFileSync(wx.env.USER_DATA_PATH+'/sample.zip','${sampleData}','base64')
      this.call=async(action,{count=1,files}={})=>action==='images'?
        Object.fromEntries(files.map(f=>[f,urls[f]])):Array.from({length:count},()=>String(++serial))
      this.save=async d=>this.setData({draft:d,accepted:d.products.slice(0,${expected?.length||2}).map(p=>[p.sku,p.images.length]),staged,
        leftovers:wx.getFileSystemManager().readdirSync(wx.env.USER_DATA_PATH).filter(s=>s.startsWith('stalllook-')).length})
      this.setData({test:${!bulk},state:'ready',brand:'${bulk?path.basename(selectedZip).split('-')[0]:'WELOVER'}',page:'商品',draft:${JSON.stringify(draft(bulk?path.basename(selectedZip).split('-')[0]:'WELOVER'))},waveNames:['秋冬 · 第1波']})
      this.edit({currentTarget:{dataset:{type:'批量录款'}}})
    }`))
  }else fs.writeFileSync(staff,code)
}
async function fixture(){
  if(material)return material.setup(store,base)
  for(const brand of brands){
    const d=draft(brand)
    if(!onboarding)d.waves.push({id:'old',season:'春夏',number:1,hero:'0.jpg'})
    for(let j=1;j<4;j++)d.looks.push({...d.looks[0],id:'look'+(j+1),photos:[[2,0,3][j-1]+'.jpg'],scene:j===1})
    d.looks[1].photos=['2.jpg','0.jpg','1.jpg']
    d.products[1].images=['3.jpg','0.jpg']
    d.products[3].images=['2.jpg']
    if(brand==='APECTA')d.products[0].images=['2.jpg']
    if(onboarding){
      for(let i=4;i<50;i++){
        const sku=brand[0]+'L'+i
        d.products.push({...d.products[1],sku,images:[(i%4)+'.jpg','1.jpg'],
          variants:[{...d.products[1].variants[0],id:sku}]})
      }
    }
    const prior=structuredClone(d)
    prior.looks=prior.looks.slice(1)
    prior.products=prior.products.slice(1)
    const previous=publication(brand,prior,null,Date.now()-7*86400000)
    const catalog=publication(brand,JSON.parse(JSON.stringify(d).replace(/"([0-3].jpg)"/g,'"'+base+'/$1"')),previous,Date.now())
    store.put('catalog',brand,catalog)
    store.put('stock',brand,{at:Date.now(),available:{...Object.fromEntries(catalog.products.flatMap(p=>p.variants.map(v=>[v.id,20]))),'25195_1M':2},
      shipments:{[catalog.products[0].sku]:5}})
  }
  if(!onboarding)await handle(store,'local',form)
}
async function longOrder(length=10){
  const brand=brands[0],original=store.get('catalog',brand)
  const d=draft(brand)
  d.waves=original.waves
  d.looks=[]
  d.products=Array.from({length},(_,i)=>({
    ...d.products[0],sku:'T'+(100+i),images:[base+'/'+(i%4)+'.jpg'],
    variants:d.products[0].variants.map(v=>({...v,id:'T'+i+v.id}))
  }))
  store.put('catalog',brand,publication(brand,d,original,Date.now()))
  const changes=d.products.flatMap(p=>p.variants.map(v=>({id:v.id,qty:2})))
  changes.push({id:'25195_1M',qty:0})
  await handle(store,'local',{brand,action:'select',changes})
}
let badCover=onboarding,offline=onboarding,badDetail=onboarding
let loseSelection=!onboarding
const server=http.createServer(async(req,res)=>{
  if(req.headers.host!=='127.0.0.1:'+port){res.writeHead(403);return res.end()}
  if(bulk&&req.method==='GET'&&req.url===packRoute){
    res.writeHead(200,{'Content-Type':'application/zip','Content-Length':sampleSize,'Cache-Control':'no-store'})
    return fs.createReadStream(selectedZip).pipe(res)
  }
  if(material&&material.serve(req,res))return
  if(req.url==='/offline.jpg'){res.writeHead(503);return res.end()}
  if(/^\/[0-3]\.jpg$/.test(req.url)){
    res.setHeader('Content-Type','image/jpeg')
    return fs.createReadStream(path.join(root,'交互原型/assets',req.url.slice(1))).pipe(res)
  }
  if(req.url!=='/rpc'||req.method!=='POST'){res.writeHead(404);return res.end()}
  let body=''
  for await(const chunk of req){body+=chunk;if(body.length>50000){res.end();return}}
  res.setHeader('Content-Type','application/json')
  try{
    const event=JSON.parse(body)
    const data=await handle(store,'local',event)
    if(event.action==='select'&&loseSelection){
      loseSelection=false
      res.writeHead(503)
      return res.end(JSON.stringify({ok:false,code:'RETRY',message:'未收到更新结果，请重试'}))
    }
    if(event.action==='browse'&&badCover){
      badCover=false
      data.products.find(p=>p.sku==='WL49').images=[base+'/offline.jpg']
    }else if(event.action==='browse'&&event.passive&&offline){
      offline=false
      return res.end(JSON.stringify({ok:false,message:'测试网络暂时中断'}))
    }
    if(event.action==='gallery'&&badDetail&&data[0]?.sku==='WL49'){
      badDetail=false
      data[0].images[1]=base+'/offline.jpg'
    }
    res.end(JSON.stringify({ok:true,data}))
  }catch(e){res.end(JSON.stringify({ok:false,code:e.code,message:e.message}))}
})
async function run(){
  buildLocal()
  await fixture()
  await new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',resolve))
  const cli=require('node:child_process').spawnSync('powershell.exe',['-NoProfile','-Command',
    '& $env:WX_CLI auto --project $env:WX_PROJECT --auto-port '+autoPort+'; exit $LASTEXITCODE'],
    {env:{...process.env,WX_CLI:cliPath,WX_PROJECT:projectPath},windowsHide:true,encoding:'utf8',timeout:90000})
  if(cli.status!==0)throw Error(cli.stderr.slice(0,600))
  let mini
  for(let i=0;i<25&&!mini;i++){
    try{mini=await automator.connect({wsEndpoint:'ws://127.0.0.1:'+autoPort})}
    catch(e){if(i===24)throw e;await new Promise(r=>setTimeout(r,800))}
  }
  const errors=[]
  mini.on('exception',e=>{errors.push(e);console.log('Exception',JSON.stringify(e).slice(0,400))})
  try{
    await new Promise(r=>setTimeout(r,2000))
    console.log('App',await mini.evaluate(()=>[getApp().ready,getApp().errs]))
    if(packTest){
      const sample=bulk?await mini.evaluate(url=>new Promise(resolve=>{
        const filePath=wx.env.USER_DATA_PATH+'/pack-drill-'+url.split('/').pop()
        wx.downloadFile({url,filePath,success:r=>resolve(r.statusCode===200?filePath:''),fail:()=>resolve('')})
      }),base+packRoute):await mini.evaluate(()=>wx.env.USER_DATA_PATH+'/sample.zip')
      assert.ok(sample,'未能从本机读取大包')
      await mini.mockWxMethod('chooseMessageFile',{errMsg:'chooseMessageFile:ok',tempFiles:[{path:sample,size:sampleSize}]})
      await mini.mockWxMethod('showModal',{confirm:true,cancel:false})
      const staff=await mini.reLaunch('/pages/staff/index')
      await staff.waitFor(900)
      console.log('form',await staff.data('form.type'))
      await (await staff.$('.pick-pack')).tap()
      for(let i=0;i<60;i++){
        await staff.waitFor(250)
        if((await staff.data('files')).length||await staff.data('error'))break
      }
      console.log('read',await staff.data('error'))
      assert.equal((await staff.data('files')).length,photoBytes?.length||3,await staff.data('error'))
      if(!bulk)await mini.screenshot({path:path.join(shots,'pack-test.png')})
      await (await staff.$('button.primary')).tap()
      if(bulk){
        for(let i=0;i<40&&!await staff.data('error');i++)await staff.waitFor(250)
        assert.match(await staff.data('error'),/已传 1 张/)
        assert.equal(await mini.evaluate(()=>wx.getFileSystemManager().readdirSync(wx.env.USER_DATA_PATH)
          .filter(s=>s.startsWith('stalllook-')).length),0)
        await (await staff.$('button.primary')).tap()
      }
      for(let i=0;i<160;i++){
        await staff.waitFor(300)
        if(await staff.data('accepted')||await staff.data('error'))break
      }
      assert.deepEqual(await staff.data('accepted'),expected||[['00123',2],['T207',1]],await staff.data('error'))
      if(bulk){
        assert.deepEqual(await staff.data('staged'),photoBytes)
        await mini.evaluate(temp=>{wx.getFileSystemManager().unlinkSync(temp);return true},sample)
      }
      assert.equal(await staff.data('leftovers'),0)
      console.log('bytes',sampleSize,'photos',photoBytes?.length||3,'leftovers',await staff.data('leftovers'))
      assert.deepEqual(errors,[])
      console.log('ZIP import, local file staging and draft OK')
      if(!bulk){
        const original=await staff.data('draft.products')
        const uploaded=await staff.data('staged')
        await mini.evaluate(()=>{
          const p=getCurrentPages().slice(-1)[0]
          p.close()
          p.setData({page:'搭配'})
          p.edit({currentTarget:{dataset:{type:'搭配'}}})
          return true
        })
        await staff.waitFor(400)
        for(const [value,index] of [[0,1],[1,0]]){
          await (await staff.$('.library-picker')).trigger('change',{value:String(value)})
          await staff.waitFor(400)
          await (await staff.$('.library-link')).tap()
          await staff.waitFor(250)
          const options=await staff.$$('.photo-library image')
          assert.equal(options.length,original[value].images.length)
          await options[index].tap()
          await staff.waitFor(300)
        }
        assert.equal(await staff.data('form.linked'),'00123 / T207')
        assert.deepEqual((await staff.data('files')).map(f=>f.path),['/mock1.png','/mock2.png'])
        await mini.screenshot({path:path.join(shots,'look-library.png')})
        await (await staff.$('button.primary')).tap()
        await staff.waitFor(500)
        assert.equal(await staff.data('error'),'')
        const look=(await staff.data('draft.looks')).find(l=>l.skus.includes('00123'))
        assert.deepEqual(look.photos,[original[0].images[1],original[1].images[0]])
        assert.deepEqual(await staff.data('staged'),uploaded)
        assert.deepEqual(errors,[])
        console.log('Two linked styles reuse two original file IDs with no extra uploads')
      }
      return
    }
    if(chatPhotos){
      await mini.mockWxMethod('chooseMessageFile',{errMsg:'chooseMessageFile:ok',tempFiles:[{path:'/sample.png',size:12000}]})
      const staff=await mini.reLaunch('/pages/staff/index')
      await staff.waitFor(800)
      await (await staff.$('[data-source="chat"]')).tap()
      await staff.waitFor(1000)
      assert.equal(await staff.data('files[0].manual'),true,await staff.data('error'))
      await (await staff.$('input[placeholder="如 00123@1"]')).input('00123@1')
      await staff.waitFor(500)
      assert.equal(await staff.data('files[0].name'),'00123@1.png')
      assert.deepEqual(errors,[])
      await mini.screenshot({path:path.join(shots,'chat-photos.png')})
      console.log('Chat image label OK')
      return
    }
    const page=await mini.currentPage()
    const shot=async name=>{
      await page.waitFor(900)
      await mini.screenshot({path:path.join(material?material.out:shots,name+'.png')})
      console.log('screen',name,await page.data('page'))
    }
    await page.waitFor(1500)
    console.log('status',await page.data('stage'),await page.data('message'))
    const tap=async(q,i=0)=>{
      const el=(await page.$$(q))[i]
      assert.ok(el,'missing '+q+' '+i)
      await el.tap()
      await page.waitFor(350)
    }
    if(material){
      await material.test(page,tap,shot)
      assert.equal(errors.length,0)
      return
    }
    if(onboarding){
      assert.equal(await page.data('stage'),'invite')
      await shot('invite')
      const inputs=await page.$$('.form input')
      for(const [i,key] of ['code','surname','city','phone'].entries())await inputs[i].input(form[key])
      await (await page.$('.form picker')).trigger('change',{value:0})
      await tap('.form button')
      assert.equal(await page.data('stage'),'invite')
      await (await page.$('.form checkbox-group')).trigger('change',{value:['yes']})
      await tap('.form button')
      for(let i=0;i<15&&await page.data('stage')!=='ready';i++)await page.waitFor(250)
      assert.equal(await page.data('stage'),'ready','invitation form submission')
      console.log('invite form OK')
      await tap('.nav view',1)
      const search=await page.$('.pad input')
      assert.equal((await page.data('results')).length,50)
      await search.input('does-not-exist')
      await page.waitFor(350)
      assert.equal((await page.data('results')).length,0)
      await search.input('wl49')
      await page.waitFor(350)
      assert.equal((await page.data('results'))[0].sku,'WL49')
      await search.input('')
      await page.waitFor(350)
      const list=await page.$('.body')
      const top=()=>mini.evaluate(()=>getCurrentPages().slice(-1)[0].scroll)
      await list.scrollTo(0,50000)
      await page.waitFor(1000)
      const before=await top()
      assert.ok(before>1000,'list scroll')
      await shot('category-offline')
      await tap('.retry-image')
      assert.equal(offline,false)
      assert.equal(await page.data('results[49].missing'),true)
      await tap('.retry-image')
      for(let i=0;i<20&&(await page.$('.retry-image'));i++)await page.waitFor(150)
      assert.ok(!await page.$('.retry-image'))
      assert.ok(Math.abs(before-await top())<5,'image retry moved list')
      await shot('category-50')
      await tap('.tile',49)
      assert.equal(await page.data('detail.sku'),'WL49')
      for(let i=0;i<20&&!await page.$('.retry-image');i++)await page.waitFor(150)
      await tap('.gallery .pick')
      await tap('.retry-image')
      for(let i=0;i<20&&await page.data('photoState')!=='ready';i++)await page.waitFor(150)
      assert.ok(!badDetail&&!await page.$('.retry-image'))
      assert.equal(await page.data('checkedImages[0]'),true)
      assert.ok(!(await page.data('detail.images'))[1].includes('offline'))
      console.log('image errors, offline retry, position and photo selection OK')
      await tap('.back')
      await page.waitFor(650)
      const after=await top()
      console.log('scroll',before,after)
      assert.ok(Math.abs(before-after)<5,'scroll not restored')
      await tap('.nav view',2)
      assert.equal((await page.data('singles')).length,47)
      await tap('.header view',1)
      await page.waitFor(600)
      assert.equal(await page.data('brand'),'APECTA')
      await tap('.nav view',1)
      assert.equal((await page.data('results')).length,50)
      assert.equal((await page.data('results'))[49].sku,'AL49')
      assert.equal(errors.length,0)
      console.log('50 styles per brand, scroll, search and wave OK')
      return
    }
    await shot('home')
    assert.equal(await page.data('stage'),'ready')
    await tap('.hero')
    assert.equal((await page.data('fresh')).length,1)
    await tap('.filters view',1)
    assert.equal((await page.data('fresh')).length,3)
    await shot('last-week')
    const week=await page.data('activeWeek')
    await tap('.strip image',0)
    assert.equal(await page.data('page'),'商品详情')
    await tap('.save',0)
    await tap('.back')
    assert.equal(await page.data('activeWeek'),week)
    assert.equal((await page.data('fresh')).length,3)
    await tap('.back')
    const hero=await page.data('wave.hero')
    await tap('.cover')
    await tap('.filters view',1)
    assert.equal(await page.data('wave.id'),'old')
    await tap('.back')
    assert.equal(await page.data('wave.hero'),hero)
    assert.ok((await page.data('scenes')).length>0)
    console.log('weekly detail and archived wave return OK')
    await tap('.nav view',2)
    await shot('looks')
    assert.equal((await page.$$('.detail-stack image')).length,2)
    const triple=await page.$('.triptych')
    const size=await triple.size()
    assert.ok(Math.abs(size.width/size.height-1.62)<0.04)
    await tap('.detail-stack image',1)
    assert.equal(await page.data('origin'),'look2')
    assert.equal((await page.data('items')).length,3)
    await tap('.back')
    if(!(await page.data('album'))[0].liked)await tap('.save')
    await tap('.nav view',4)
    await shot('liked')
    await tap('.nav view',1)
    await shot('category')
    await tap('.tile')
    await shot('detail')
    await tap('.gallery .pick')
    assert.equal((await page.data('downloads')).length,1)
    await tap('.back')
    await tap('.tile',1)
    for(let i=0;i<20&&await page.data('photoState')==='loading';i++)await page.waitFor(200)
    assert.equal(await page.data('photoState'),'ready')
    await tap('.gallery .pick',1)
    assert.equal((await page.data('downloads')).length,2)
    await tap('.back')
    await tap('.tile')
    assert.equal((await page.data('checkedImages'))[0],true)
    await mini.mockWxMethod('getPrivacySetting',{needAuthorization:false})
    await mini.mockWxMethod('getSetting',{authSetting:{'scope.writePhotosAlbum':true}})
    await mini.mockWxMethod('saveImageToPhotosAlbum',{errMsg:'saveImageToPhotosAlbum:ok'})
    await tap('.outline',1)
    await page.waitFor(1200)
    assert.equal((await page.data('downloads')).length,0)
    await mini.restoreWxMethod('getPrivacySetting')
    await mini.restoreWxMethod('getSetting')
    await mini.restoreWxMethod('saveImageToPhotosAlbum')
    await tap('.primary')
    await shot('select')
    const input=(await page.$$('.spec input'))[4]
    await input.input('10')
    await page.waitFor(400)
    await tap('.dock .primary')
    for(let i=0;i<25&&await page.data('busy');i++)await page.waitFor(200)
    assert.equal(loseSelection,false)
    assert.equal(await page.data('page'),'搭配选款')
    assert.equal((await page.data('cart')).length,0)
    assert.equal(String(await input.value()),'10')
    await tap('.dock .primary')
    await page.waitFor(500)
    assert.equal(await page.data('page'),'搭配选款')
    assert.equal((await page.data('cart')).length,1)
    assert.equal((await page.data('cart'))[0].qty,10)
    await tap('.nav view',3)
    await shot('cart')
    await tap('.primary')
    await page.waitFor(1600)
    await shot('report')
    assert.ok(await page.data('preview'),'report image missing')
    assert.match((await page.data('report')).confirmation,/预计 8 件/)
    const original=await page.data('report')
    await mini.evaluate(()=>{
      const page=getCurrentPages().slice(-1)[0]
      page.setData({preview:'','report.rows[0].image':'expired'})
    })
    await page.waitFor(250)
    await tap('.primary')
    for(let i=0;i<30&&!await page.data('preview');i++)await page.waitFor(300)
    assert.ok(await page.data('preview'),'retry did not render')
    const retried=await page.data('report')
    assert.ok(original.id&&original.id===retried.id)
    assert.equal(retried.rows[0].image,original.rows[0].image)
    console.log('report retry refreshed original receipt')
    await longOrder()
    await tap('.header view',0)
    await page.waitFor(500)
    assert.equal((await page.data('cart')).length,90)
    await tap('.nav view',3)
    await tap('.primary')
    for(let t=0;t<30&&!await page.data('preview');t++)await page.waitFor(400)
    assert.ok(await page.data('preview'),'90-line report missing')
    const png=await mini.evaluate(()=>{
      const current=getCurrentPages().slice(-1)[0]
      return wx.getFileSystemManager().readFileSync(current.data.preview,'base64')
    })
    const bytes=Buffer.from(png,'base64')
    assert.equal(bytes.readUInt32BE(16),900)
    assert.equal(bytes.readUInt32BE(20),7776)
    fs.writeFileSync(path.join(shots,'order-90.png'),bytes)
    console.log('90 rows exported',bytes.length,'bytes')
    await longOrder(23)
    await tap('.header view',0)
    await page.waitFor(500)
    assert.equal((await page.data('cart')).length,207)
    await tap('.nav view',3)
    await tap('.primary')
    for(let t=0;t<40&&!await page.data('preview');t++)await page.waitFor(350)
    const sheets=await page.data('sheets')
    assert.equal(new Set(sheets).size,3)
    for(let i=0;i<3;i++){
      if(i)await tap('.sheet-nav text',2)
      assert.equal(await page.data('preview'),sheets[i])
      const image=Buffer.from(await mini.evaluate(()=>wx.getFileSystemManager().readFileSync(getCurrentPages().slice(-1)[0].data.preview,'base64')),'base64')
      assert.equal(image.readUInt32BE(16),900)
      assert.ok(image.readUInt32BE(20)<=7800)
      fs.writeFileSync(path.join(shots,'order-207-'+(i+1)+'.png'),image)
    }
    console.log('207 rows exported, 3 distinct pages')
    await mini.evaluate(()=>{getApp().albumAttempts=[]})
    await mini.mockWxMethod('getPrivacySetting',{needAuthorization:false})
    await mini.mockWxMethod('getSetting',{authSetting:{'scope.writePhotosAlbum':true}})
    try{
      const attempts=()=>mini.evaluate(()=>getApp().albumAttempts)
      await tap('.primary')
      await page.waitFor(300)
      assert.deepEqual(await attempts(),sheets.slice(0,2))
      assert.equal(await page.data('savedSheets'),1)
      assert.match(await (await page.$('.primary')).text(),/继续保存剩余 2 张/)
      await mini.mockWxMethod('getSetting',{authSetting:{'scope.writePhotosAlbum':false}})
      await mini.mockWxMethod('showModal',{confirm:false,cancel:true})
      await tap('.primary')
      assert.deepEqual(await attempts(),sheets.slice(0,2))
      assert.equal(await page.data('savedSheets'),1)
      await mini.mockWxMethod('showModal',{confirm:true,cancel:false})
      await mini.mockWxMethod('openSetting',{authSetting:{'scope.writePhotosAlbum':true}})
      await tap('.primary')
      await page.waitFor(300)
      assert.deepEqual(await attempts(),[sheets[0],sheets[1],sheets[1],sheets[2]])
      assert.equal(await page.data('savedSheets'),0)
      console.log('207 rows album retry OK, pages 1 2 / denied / 2 3')
    }finally{
      for(const method of ['getSetting','getPrivacySetting','showModal','openSetting'])await mini.restoreWxMethod(method)
    }
    await tap('.nav view',1)
    await tap('.tile')
    await tap('.primary')
    const fields=await page.$$('.spec input')
    await fields[0].input('7')
    await fields[1].input('8')
    const updated=store.get('catalog',brands[0])
    const sku=await page.data('items[0].sku')
    updated.products.find(p=>p.sku===sku).variants.shift()
    store.put('catalog',brands[0],updated)
    await tap('.dock .primary')
    for(let t=0;t<25&&!await page.data('items[0].variants[0].pendingRemoval');t++)await page.waitFor(200)
    const variants=await page.data('items[0].variants')
    assert.equal(variants[0].status,'已下架')
    assert.equal(variants[0].count,null)
    assert.equal(variants[0].qty,7)
    assert.equal(variants[1].qty,8)
    await tap('.warn text')
    await tap('.dock .primary')
    await page.waitFor(500)
    assert.equal((await page.data('cart')).find(r=>r.id===variants[1].id).qty,8)
    console.log('mid-selection delisting: rejected, refreshed, remaining edits retained')
    assert.equal(errors.length,0)
    console.log('WX simulator OK')
  }finally{mini.disconnect()}
}
const timeout=setTimeout(()=>{console.error('IDE test timed out');process.exit(2)},165000)
run().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)}).finally(()=>{clearTimeout(timeout);server.close()})
