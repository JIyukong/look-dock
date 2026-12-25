const {connect}=require('./wechat-cloud-test')
const assert=require('node:assert/strict')
const path=require('node:path')
const mode=process.argv[2]
async function run(){
  const mini=await connect()
  try{
    const errors=[]
    mini.on('exception',e=>errors.push(String(e.message).slice(0,120)))
    let page
    if(mode==='owner'||mode==='locked'){
      await new Promise(r=>setTimeout(r,2200))
      let front=await mini.currentPage()
      if(front.path!=='pages/showroom/index')front=await mini.reLaunch('/pages/showroom/index')
      console.log('checking showroom entry')
      for(let i=0;i<65;i++){
        if(await front.data('stage')!=='loading'&&(mode==='locked'||await front.$('.staff-link')))break
        await front.waitFor(250)
      }
      assert.equal(await front.data('stage'),'error')
      assert.match(await front.data('message'),/撤销/)
      const link=await front.$('.staff-link')
      if(mode==='owner'){
        assert.ok(link,'owner link missing')
        console.log('opening owner view')
        await link.tap()
        await new Promise(r=>setTimeout(r,1000))
        page=await mini.currentPage()
        assert.equal(page.path,'pages/staff/index')
      }else{
        await front.waitFor(900)
        assert.equal(await front.$('.staff-link'),null)
      }
    }
    if(!page)page=await mini.reLaunch('/pages/staff/index')
    const wait=async(fn,what)=>{
      for(let i=0;i<60;i++){
        if(await fn())return
        await page.waitFor(250)
      }
      throw Error(what+' timed out '+(await page.data('error')||'')+' '+errors.join(','))
    }
    const idle=async()=>await page.data('busy')===false
    await wait(async()=>await idle()&&await page.data('state')!=='loading','staff boot')
    assert.equal(await page.data('test'),true)
    const state=await page.data('state')
    if(mode==='locked'){
      assert.equal(state,'locked')
      const id=await page.data('id')
      assert.match(id,/^mp_[0-9a-f]{28}$/)
      assert.ok(!await page.data('draft'))
      assert.equal((await page.data('rows')).length,0)
      console.log('locked, no admin data')
      return
    }
    assert.ok(['owner','authorized','inventory','invites','concurrent','batch','shelf','review','pack'].includes(mode))
    assert.equal(state,'ready',await page.data('error'))
    if(mode==='concurrent'){
      assert.ok((await page.data('menu')).includes('客户'))
      const probe=await mini.evaluate(async()=>{
        const rpc=async(action,args={})=>(await wx.cloud.callFunction({
          name:'sl2TestOperations',data:{action,...args}
        })).result
        const issued=await rpc('invite',{test:true})
        if(!issued.ok||!issued.data.test)return {issued:false}
        const {id}=issued.data
        const cancel=()=>rpc('cancelInvite',{id}).then(r=>r.ok?'ok':r.code,()=>'network')
        const outcomes=await Promise.all([cancel(),cancel(),cancel()])
        const replay=await cancel()
        const state=(await rpc('invites')).data.rows.find(row=>row.id===id)?.state
        return {issued:true,outcomes,replay,state}
      })
      assert.ok(probe.issued)
      assert.equal(probe.outcomes.filter(r=>r==='ok').length,1)
      assert.ok(probe.outcomes.every(r=>['ok','INVALID','RETRY'].includes(r)))
      assert.equal(probe.replay,'INVALID')
      assert.equal(probe.state,'已作废')
      assert.deepEqual(errors,[])
      console.log('concurrent test invite cancellations',probe.outcomes,'replay',probe.replay)
      return
    }
    const tap=async(q,i=0)=>{
      const el=(await page.$$(q))[i]
      assert.ok(el,'missing '+q+' '+i)
      await el.tap()
      await page.waitFor(400)
      await wait(idle,'operation '+q)
      assert.equal(await page.data('error'),'')
    }
    const nav=async name=>{
      const i=(await page.data('menu')).indexOf(name)
      await tap('.menu view',i)
      assert.equal(await page.data('page'),name)
    }
    const shot=async name=>{
      await page.waitFor(900)
      await mini.screenshot({path:path.resolve(__dirname,'../output/wechat/staff-'+name+'.png')})
    }
    if(mode==='owner'){
      console.log('checking menu')
      assert.deepEqual(await page.data('menu'),['商品','波段','搭配','预览发布','历史版本','客户','回访','库存核对'])
      await nav('客户')
      await nav('回访')
      await nav('库存核对')
      await tap('.brand',1)
      assert.equal(await page.data('brand'),'APECTA')
      await nav('商品')
      assert.equal((await page.data('rows'))[0].sku,'A001')
      console.log('checking resume')
      await mini.evaluate(()=>{getCurrentPages().slice(-1)[0].onHide();return true})
      assert.equal(await page.data('covered'),true)
      await mini.evaluate(()=>{getCurrentPages().slice(-1)[0].onShow();return true})
      await wait(async()=>!await page.data('covered'),'owner resume')
      assert.equal(await page.data('state'),'ready')
      assert.deepEqual(errors,[])
      console.log('one admin, both brands, all menus and resume verified')
      return
    }
    if(mode==='review'){
      await nav('预览发布')
      assert.equal(await page.data('preview.count'),4)
      assert.equal(await page.data('preview.album[0].caption'),'W0 / W1 / W2')
      assert.match(await page.data('rows[0].colors'),/米灰 M/)
      assert.equal((await page.$$('.pair image')).length,1)
      await shot('review')
      assert.deepEqual(errors,[])
      console.log('native album, hero and sizes OK')
      return
    }
    if(mode==='shelf'){
      assert.equal(await page.data('brand'),'WELOVER')
      const original=await page.data('draft')
      assert.deepEqual(original.products.map(p=>p.sku).sort(),['25195','W0','W1','W2'])
      assert.equal(await page.data('published'),false)
      const version=await page.data('version')
      await mini.mockWxMethod('showModal',{confirm:true,cancel:false,errMsg:'showModal:ok'})
      try{
        for(const offline of [true,false]){
          await tap(offline?'.take-off':'.put-back')
          const options=await page.data('form.options')
          assert.equal(options.length,offline?4:2)
          await (await page.$('.shelf checkbox-group')).trigger('change',{value:['W0','W1']})
          await tap('.shelf .primary')
          assert.equal(await page.data('version'),version+(offline?1:2))
          await nav('预览发布')
          assert.equal(await page.data('preview.count'),offline?2:4)
          assert.equal(await page.data('preview.hiddenLooks'),offline?1:0)
          if(offline)await shot('shelf')
          await nav('商品')
        }
        assert.ok(require('node:util').isDeepStrictEqual(await page.data('draft'),original),'draft not restored')
        assert.deepEqual(errors,[])
        console.log('native shelf preview and restoration OK')
      }finally{await mini.restoreWxMethod('showModal')}
      return
    }
    if(mode==='pack'){
      const root=path.resolve(__dirname,'..')
      const fs=require('node:fs')
      const equal=require('node:util').isDeepStrictEqual
      const rpc=async(action,args={})=>{
        const r=await mini.evaluate(async data=>(await wx.cloud.callFunction({
          name:'sl2TestOperations',data
        })).result,{action,brand:'WELOVER',...args})
        assert.ok(r.ok,action+' '+r.code)
        return r.data
      }
      const original=await page.data('draft'),version=await page.data('version')
      assert.equal(original.brand,'WELOVER')
      assert.equal(original.products.length,4)
      assert.ok(original.products.every(p=>p.images.every(url=>url.includes('/sl2test/WELOVER/'))))
      const maps=await Promise.all(['WELOVER','APECTA'].map(brand=>rpc('mapping',{brand})))
      const at=Date.now()-2000
      const snapshots=maps.map(m=>{
        assert.equal(m.products.length,4)
        assert.ok(m.products.every(p=>[m.brand==='WELOVER'?'25195':'A001',...['0','1','2'].map(i=>m.brand[0]+i)].includes(p.sku)))
        return {at,brand:m.brand,revision:m.revision,unknown:[],
          stock:m.products.flatMap(p=>p.variants.map(v=>({sku:p.sku,id:v.id,available:v.id==='25195_1M'?2:15}))),
          shipments:[{sku:m.products[0].sku,count:8}]}
      })
      assert.ok((await rpc('batch',{at,snapshots})).changed)
      assert.equal((await rpc('batch',{at,snapshots})).changed,false)
      console.log('isolated fixture stocks refreshed and replayed')
      const sample=fs.readFileSync(path.join(root,'output/device-test/sample-igszgxha/StallLook-test.zip'))
      assert.equal(require('node:crypto').createHash('sha256').update(sample).digest('hex'),'7e2155ae2bf092c00ce9f7f213b1ceaa761d7e2923af3c1af05270b020c30c5b')
      const local=await mini.evaluate(base64=>{
        const target=wx.env.USER_DATA_PATH+'/sl2-sample-'+Date.now()+'.zip'
        wx.getFileSystemManager().writeFileSync(target,base64,'base64')
        return target
      },sample.toString('base64'))
      let submitted=false
      try{
        await tap('.bar button',1)
        assert.equal(await page.data('form.type'),'批量录款')
        await mini.mockWxMethod('chooseMessageFile',{tempFiles:[{name:'StallLook-test.zip',path:local,size:sample.length}],errMsg:'chooseMessageFile:ok'})
        await mini.mockWxMethod('showModal',{confirm:true,cancel:false,errMsg:'showModal:ok'})
        await tap('.pick-pack')
        await wait(async()=> (await page.data('files')).length===3,'pack')
        submitted=true
        await tap('form .primary')
        assert.equal(await page.data('version'),version+1)
        const saved=await rpc('draft')
        const fresh=saved.draft.products.slice(0,2)
        assert.deepEqual(fresh.map(p=>[p.sku,p.priceFen,p.variants.length,p.images.length]),[['00123',16800,5,2],['T207',12850,4,1]])
        for(const p of fresh)for(const [index,fileID] of p.images.entries()){
          assert.match(fileID,/\/sl2test\/WELOVER\/[a-f0-9]{32}\.png$/)
          const raw=await mini.evaluate(async fileID=>{
            const r=await wx.cloud.downloadFile({fileID})
            return wx.getFileSystemManager().readFileSync(r.tempFilePath,'base64')
          },fileID)
          assert.ok(fs.readFileSync(path.join(root,'output/device-test/numbered',p.sku+'@'+(index+1)+'.png')).equals(Buffer.from(raw,'base64')))
        }
        await nav('预览发布')
        assert.equal(await page.data('preview.count'),6)
        await shot('pack-preview')
        assert.deepEqual(errors,[])
        console.log('two styles, nine variants and three images verified byte for byte')
      }finally{
        if(submitted){
          const saved=await rpc('draft')
          if(saved.version===version+1&&equal(saved.draft.products.slice(0,2).map(p=>p.sku),['00123','T207'])&&
             equal({...saved.draft,products:saved.draft.products.slice(2)},original)){
            await rpc('save',{version:saved.version,draft:original})
          }
          assert.ok(equal((await rpc('draft')).draft,original),'check isolated draft')
          console.log('isolated draft restored')
        }
        await mini.restoreWxMethod('showModal')
        await mini.restoreWxMethod('chooseMessageFile')
        await mini.evaluate(file=>{wx.getFileSystemManager().unlinkSync(file);return true},local)
      }
      return
    }
    if(mode==='batch'){
      const sku='TESTBATCH01'
      assert.equal(await page.data('brand'),'WELOVER')
      assert.ok((await page.data('menu')).includes('商品'))
      const original=await page.data('draft')
      assert.equal(original.products.length,4)
      assert.ok(!original.products.some(p=>p.sku===sku))
      assert.equal(await page.data('published'),false)
      const version=await page.data('version')
      await tap('.bar button',1)
      assert.equal(await page.data('form.type'),'批量录款')
      const rows=sku+'\t测试样衣\t针织\t128.50\t米白\t#eeeedd\tS,M\t测试'
      await (await page.$('textarea')).input(rows)
      const png=require('node:fs').readFileSync(path.resolve(__dirname,'../output/staging/WELOVER.png'))
      const local=await mini.evaluate((base64)=>{
        const name=wx.env.USER_DATA_PATH+'/sl2-test-'+Date.now()+'.png'
        wx.getFileSystemManager().writeFileSync(name,base64,'base64')
        return name
      },png.toString('base64'))
      try{
        await mini.mockWxMethod('chooseMessageFile',{tempFiles:[{name:sku+'@1.png',path:local,size:png.length}],errMsg:'chooseMessageFile:ok'})
        await mini.mockWxMethod('showModal',{confirm:true,cancel:false,errMsg:'showModal:ok'})
        await tap('form .bar button')
        assert.equal((await page.data('files')).length,1)
        await tap('form .primary')
        assert.equal(await page.data('version'),version+1)
        const product=await page.data('draft.products[0]')
        assert.equal(product.sku,sku)
        assert.equal(product.priceFen,12850)
        assert.deepEqual(product.variants.map(v=>v.size),['S','M'])
        assert.match(product.images[0],/\/sl2test\/WELOVER\/[a-f0-9]{32}\.png$/)
        assert.ok((await page.data('urls'))[product.images[0]]?.startsWith('https://'))
        await nav('预览发布')
        assert.equal(await page.data('preview.count'),5)
        await shot('batch-preview')
        await nav('商品')
        await tap('.tile')
        assert.equal(await page.data('form.sku'),sku)
        await tap('form .danger')
        assert.equal(await page.data('version'),version+2)
        assert.ok(require('node:util').isDeepStrictEqual(await page.data('draft'),original),'draft not restored')
        assert.deepEqual(errors,[])
        console.log('native batch, upload, preview and draft restoration OK')
      }finally{
        await mini.restoreWxMethod('showModal')
        await mini.restoreWxMethod('chooseMessageFile')
        await mini.evaluate(file=>wx.getFileSystemManager().unlinkSync(file),local)
      }
      return
    }
    if(mode==='invites'){
      await nav('客户')
      await tap('.bar button',2)
      const code=await page.data('code')
      assert.ok(/^[A-F0-9]{12}$/.test(code))
      assert.ok(await page.data('expires'))
      await tap('.bar button')
      await tap('.bar button',1)
      const rows=await page.data('codes.rows')
      assert.ok(!JSON.stringify(rows).includes(code))
      assert.equal(rows[0].tail,code.slice(-4))
      assert.equal(rows[0].state,'未使用')
      assert.equal(rows[0].test,true)
      await mini.mockWxMethod('showModal',{confirm:true,cancel:false,errMsg:'showModal:ok'})
      try{await tap('.row .danger')}finally{await mini.restoreWxMethod('showModal')}
      const cancelled=await page.data('codes.rows')
      assert.equal(cancelled[0].id,rows[0].id)
      assert.equal(cancelled[0].state,'已作废')
      await tap('.bar button')
      await tap('.row button')
      assert.equal(await page.data('customer.phone'),'*******0000')
      assert.equal(await page.data('customer.active'),false)
      assert.equal((await page.$$('.panel .bar button')).length,0)
      assert.deepEqual(errors,[])
      console.log('issue, masked history, cancellation, revoked contact OK')
      return
    }
    if(mode==='inventory'){
      await nav('库存核对')
      await require('./inventory-drill')({mini,page,shot,tap})
      return
    }
    assert.equal((await page.data('rows')).length,4)
    await shot('catalog')
    await tap('.tile')
    assert.equal(await page.data('form.sku'),'25195')
    await shot('editor')
    const original=await page.data('draft.products[0].variants')
    const version=await page.data('version')
    await mini.evaluate(()=>{wx.pageScrollTo({scrollTop:2600,duration:0})})
    await page.waitFor(600)
    await shot('specs')
    await tap('form .primary')
    await wait(async()=>await page.data('version')!==version||!!await page.data('error'),'save')
    assert.equal(await page.data('version'),version+1)
    const after=await page.data('draft.products[0].variants')
    assert.deepEqual(after.map(v=>v.id),original.map(v=>v.id))
    console.log('saved with unchanged variant ids')
    await nav('预览发布')
    assert.equal(await page.data('preview.count'),4)
    await shot('preview')
    await nav('波段')
    await nav('搭配')
    await nav('历史版本')
    assert.ok((await page.data('rows')).length>=2)
    await nav('客户')
    assert.equal((await page.data('rows'))[0].active,false)
    await nav('回访')
    assert.equal((await page.data('stats'))[1][1],'无样本')
    await nav('库存核对')
    assert.equal((await page.data('rows')).length,4)
    await tap('.brand',1)
    assert.equal(await page.data('brand'),'APECTA')
    assert.equal((await page.data('rows'))[0].sku,'A001')
    assert.deepEqual(errors,[])
    console.log('native employee workspace OK')
  }finally{mini.disconnect()}
}
setTimeout(()=>process.exit(3),120000)
run().then(()=>process.exit(0),e=>{console.error(e.message?.slice(0,220),e.stack.split('\n').filter(x=>x.includes('staff-native-test.js')).slice(0,3));process.exit(1)})
