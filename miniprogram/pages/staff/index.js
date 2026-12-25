'use strict'
const {menus,copy,replace,specs,product,parseBatch,summarize,policies,weeklyReport}=require('./model')
const folder='sl2'
const {openPack,stagePhoto,clearStaged}=require('./pack')
const attr=e=>e.currentTarget.dataset
const notify=title=>wx.showToast({title,icon:'none',duration:2300})
const stamp=at=>at?new Date(at+28800000).toISOString().slice(0,16).replace('T',' '):'待同步'
const confirm=content=>new Promise(resolve=>wx.showModal({title:'请确认',content,success:r=>resolve(r.confirm),fail:()=>resolve(false)}))
const privateData=()=>({contactPhone:'',code:'',expires:'',codes:null,customer:null})
const blank=()=>({...privateData(),draft:null,form:null,library:null,files:[],urls:{},rows:[],preview:null,stats:[],trend:[],waveNames:[],query:'',error:'',health:null,stockDetail:null})
Page({
  data:{...blank(),alerts:[],brands:['WELOVER','APECTA'],brand:'WELOVER',state:'loading',menu:[],page:'',busy:false,
    policyNames:['需确认','可预订','不接预订'],numbers:['第一波','第二波','第三波'],test:folder==='sl2test'},
  onLoad(){this.retry()},
  desktop(){
    wx.showActionSheet({itemList:['授权我的电脑','退出电脑登录'],success:({tapIndex})=>{
      if(tapIndex===1)return this.run(async()=>{
        await this.call('closeDesktop')
        notify('电脑已退出')
      })
      wx.showModal({title:'授权我的电脑',editable:true,placeholderText:'自己电脑上的 8 位配对码',
        content:'',confirmText:'下一步',success:({confirm:ok,content})=>{
          if(!ok)return
          const code=(content||'').trim()
          if(!/^\d{8}$/.test(code))return notify('请输入 8 位数字')
          this.run(async()=>{
            if(!await confirm('只授权你正在使用的电脑。该电脑可管理两个品牌和客户，最长 8 小时。请勿使用他人发送的配对码。'))return
            const result=await this.call('approveDesktop',{code})
            notify('已授权至 '+stamp(result.expires))
          })
        }})
    }})
  },
  onShow(){
    this.hidden=false
    if(this.data.covered)this.resume()
  },
  async resume(){
    if(this.hidden||this.data.busy||this.checking)return
    if(this.data.state!=='ready')return this.setData({covered:false})
    this.checking=true
    this.setData({recheckFailed:false})
    const epoch=this.background
    try{
      const {id}=await this.call('identity')
      if(epoch!==this.background)return
      if(id!==this.data.id){
        this.lock('微信身份已变化，请重新验证')
        this.setData({id:''})
      }else{
        const inventory=this.data.page==='库存核对'&&!!this.data.health
        const {roles,alerts=[]}=await this.call('session',{stockAlerts:!inventory})
        if(epoch!==this.background)return
        if(JSON.stringify(menus(roles))!==JSON.stringify(this.data.menu))this.lock('权限已调整，请重新验证')
        else if(inventory){
          const report=await this.call('stockStatus',{stockAlerts:true})
          if(epoch!==this.background)return
          this.showStock(report,this.data.pendingOnly)
        }else this.setData({alerts})
      }
      this.setData({covered:false})
    }catch(e){
      if(epoch!==this.background)return
      if(['LOGIN','DENIED','MAINTENANCE'].includes(e.code)){
        this.lock(e.message)
        this.setData({covered:false})
      }else this.setData({recheckFailed:true})
    }finally{
      this.checking=false
      if(epoch!==this.background&&!this.hidden)this.resume()
    }
  },
  lock(error){
    this.transfers=null
    this.values=null
    this.stock=[]
    clearTimeout(this.mask)
    this.setData({...blank(),alerts:[],state:'locked',page:'',menu:[],error})
  },
  onHide(){
    this.hidden=true
    this.background=(this.background||0)+1
    clearTimeout(this.mask)
    this.setData({contactPhone:'',covered:true,recheckFailed:false})
  },
  onUnload(){this.transfers=null;this.hidden=true;this.background=(this.background||0)+1;clearTimeout(this.mask)},
  async call(action,params={}){
    const {result}=await wx.cloud.callFunction({name:'stallOperations',data:{brand:this.data.brand,...params,action}})
    if(!result||!result.ok)throw Object.assign(Error(result?.message||'请重试'),{code:result?.code})
    return result.data
  },
  async run(fn){
    if(this.data.busy||this.data.covered)return
    this.setData({busy:true,error:''})
    try{await fn()}catch(e){
      const error=e.message||'无法连接，请重试'
      if(['LOGIN','DENIED','MAINTENANCE'].includes(e.code)||this.data.state==='loading'){
        this.lock(error)
      }else this.setData({error})
    }finally{
      this.setData({busy:false})
      if(this.data.covered&&!this.hidden)this.resume()
    }
  },
  retry(){return this.run(()=>this.start())},
  async start(){
    this.setData({...blank(),state:'loading'})
    const {id}=await this.call('identity')
    this.setData({id})
    const {roles,alerts=[]}=await this.call('session',{stockAlerts:true})
    const menu=menus(roles)
    if(!menu.length)throw Error('请核对管理员绑定')
    this.setData({menu,alerts,state:'ready'})
    await this.load(menu[0])
  },
  copy(e){wx.setClipboardData({data:attr(e).value})},
  switchBrand(e){this.run(async()=>{
    const brand=attr(e).id
    if(brand===this.data.brand)return
    if(this.data.form&&!await confirm('切换品牌将放弃当前未保存的内容。'))return
    this.setData({...blank(),brand})
    await this.load(this.data.page)
  })},
  nav(e){this.run(async()=>{
    if(this.data.form&&!await confirm('离开将放弃当前未保存的内容。'))return
    await this.load(attr(e).id)
  })},
  reload(){this.run(()=>this.load(this.data.page))},
  async load(page,offset=0){
    this.transfers=null
    this.values=null
    this.stock=[]
    wx.pageScrollTo({scrollTop:0,duration:0})
    this.setData({...blank(),page,offset,more:false})
    if(page==='客户'){
      const {rows,more}=await this.call('customers',{offset})
      this.setData({rows:rows.map(r=>({...r,date:stamp(r.joined)})),more})
    }else if(page==='回访'){
      const {current,trend}=await weeklyReport((action,args)=>this.call(action,args))
      this.setData({stats:summarize(current),trend})
    }else if(page==='库存核对'){
      this.showStock(await this.call('stockStatus',{stockAlerts:true}))
    }else{
      const {draft,version,published}=await this.call('draft')
      this.setData({draft,version,published:version===published,waveNames:draft.waves.map(w=>w.season+' · 第'+w.number+'波')})
      if(page==='历史版本'){
        const rows=await this.call('revisions')
        this.setData({rows:rows.map(r=>({...r,date:stamp(r.archived)}))})
        return
      }
      const files=page==='波段'?draft.waves.map(w=>w.hero):page==='搭配'?draft.looks.map(l=>l.photos[0]):draft.products.map(p=>p.images[0])
      if(page==='预览发布'){
        const current=draft.waves.find(w=>w.id===draft.current)
        if(current)files.push(current.hero)
        for(const look of draft.looks)files.push(...look.photos)
      }
      const ids=[...new Set(files)],urls={}
      for(let i=0;i<ids.length;i+=50)Object.assign(urls,await this.call('images',{files:ids.slice(i,i+50)}))
      this.setData({urls})
      if(page==='预览发布'&&version){
        const p=await this.call('preview',{version})
        this.setData({preview:{count:p.products.length,looks:p.looks.length,fresh:p.fresh.length,singles:p.singles.join('、')||'无',
          offline:p.offline?.join('、')||'',hiddenLooks:p.hiddenLooks||0,cover:p.waves.find(w=>w.id===p.current),
          album:p.looks.map(l=>({id:l.id,photos:l.photos,caption:l.skus.join(' / '),scene:l.scene}))},
          rows:p.products.map(item=>({...item,colors:item.variants.map(v=>v.color+' '+v.size).join('、')}))})
      }else this.filter('')
    }
  },
  showStock({products,at,failedAt,alerts=[],...health},pendingOnly=false){
    this.stock=products
    this.setData({alerts,rows:pendingOnly?products.filter(p=>p.pending):products,
      sourceTime:stamp(at),failedTime:failedAt?stamp(failedAt):'',health,pendingOnly,stockDetail:null})
  },
  pending(){
    const pendingOnly=!this.data.pendingOnly
    this.setData({pendingOnly,stockDetail:null,rows:pendingOnly?this.stock.filter(p=>p.pending):this.stock})
  },
  inspect(e){this.setData({stockDetail:this.data.stockDetail===attr(e).id?null:attr(e).id})},
  filter(query){
    const d=this.data.draft
    this.setData({query,rows:this.data.page==='商品'?d.products.filter(p=>(p.sku+' '+p.name+' '+p.category).toUpperCase().includes(query.trim().toUpperCase())):
      this.data.page==='搭配'?d.looks.map(l=>({...l,caption:l.skus.join(' / ')})):d.waves})
  },
  search(e){this.filter(e.detail.value)},
  shelf(e){
    if(this.data.busy)return
    const type=attr(e).type,offline=type==='批量下架',d=this.data.draft
    const options=d.products.filter(p=>!!p.offline!==offline).map(p=>({
      sku:p.sku,name:p.name,wave:this.data.waveNames[d.waves.findIndex(w=>w.id===p.wave)],image:p.images[0]
    }))
    if(!options.length)return notify(offline?'没有可下架的商品':'没有可重新上架的商品')
    this.values={skus:[]}
    this.setData({form:{type,offline,options,shelf:true},error:''})
  },
  updateShelf(){this.run(async()=>{
    const {form,version,brand}=this.data,skus=this.values.skus.slice()
    if(!skus.length)throw Error('请选择款号')
    if(!await confirm(brand+' '+form.type+' '+skus.length+' 款？仅修改草稿，发布后生效。'))return
    await this.call('shelf',{offline:form.offline,skus,version})
    await this.load('商品')
    notify('已调整草稿，请到预览发布核对')
  })},
  edit(e){
    if(this.data.busy||this.data.page==='预览发布')return
    const {id,type}=attr(e),d=this.data.draft
    if(type!=='波段'&&!d.waves.length)return notify('请先创建波段')
    const item=(type==='波段'?d.waves:type==='搭配'?d.looks:d.products).find(r=>id&&(r.sku||r.id)===id)
    const form={...item,type,id:id||'',specs:item?.variants?specs(item):'',price:item?item.priceFen/100:'',
      wave:Math.max(0,d.waves.findIndex(w=>w.id===(item?.wave||d.current))),policy:Math.max(0,policies.indexOf(item?.policy)),
      number:(item?.number||1)-1,current:id?d.current===id:!d.current,
      linked:type==='搭配'?item?.skus.join(' / ')||'':'',
      options:type==='搭配'?d.products.map(p=>({sku:p.sku,name:p.name,selected:!!item?.skus.includes(p.sku)})):[]}
    if(type!=='商品')form.price=''
    this.values={sku:form.sku||'',name:form.name||'',category:form.category||'',price:String(form.price),
      selling:form.selling||'',specs:form.specs,rows:'',season:form.season||'',current:form.current,
      skus:form.skus||[],scene:!!form.scene}
    this.transfers={brand:this.data.brand,next:0,done:new Map()}
    this.setData({form,library:null,files:[],error:''})
  },
  field(e){
    if(!this.values)return
    const key=attr(e).key,value=e.detail.value
    this.values[key]=value
    if(key==='skus'&&this.data.form?.type==='搭配')this.updateLinks(value)
  },
  updateLinks(skus){
    this.values.skus=skus
    const options=this.data.form.options.map(o=>({...o,selected:skus.includes(o.sku)}))
    const patch={'form.linked':skus.join(' / '),'form.options':options,error:''}
    if(this.data.library)patch['library.linked']=skus.includes(this.data.library.sku)
    this.setData(patch)
  },
  linkPhotoProduct(){
    const {library,form,busy}=this.data
    if(!library||form?.type!=='搭配'||busy||!this.values||this.values.skus.includes(library.sku))return
    if(form.options.some(o=>o.sku===library.sku))this.updateLinks([...this.values.skus,library.sku])
  },
  pick(e){this.setData({['form.'+attr(e).key]:Number(e.detail.value)})},
  close(){if(!this.data.busy){this.transfers=null;clearTimeout(this.mask);this.setData({...privateData(),form:null,library:null,files:[],error:''})}},
  async browsePhotos(e){
    const session=this.transfers,draft=this.data.draft
    const product=draft?.products[Number(e.detail.value)]
    if(!product||this.data.busy||!session||!['搭配','波段'].includes(this.data.form?.type)||
      session.brand!==draft.brand||session.brand!==this.data.brand)return
    const request=session.libraryRequest={}
    const valid=()=>this.transfers===session&&session.libraryRequest===request&&session.brand===this.data.brand
    this.setData({library:null,error:''})
    try{
      const urls=await this.call('images',{files:product.images})
      if(!valid())return
      if(product.images.some(id=>!urls[id]))throw Error('图片未加载完整，请重新选择款号')
      this.setData({library:{sku:product.sku,linked:this.values.skus.includes(product.sku),name:product.name||'',photos:product.images.map(id=>urls[id])}})
    }catch(err){
      if(!valid())return
      if(['LOGIN','DENIED','MAINTENANCE'].includes(err.code))this.lock(err.message)
      else this.setData({error:err.message||'请重新选择款号'})
    }
  },
  usePhoto(e){
    const {form,library,files,draft,brand}=this.data,session=this.transfers
    if(!session||!library||!['搭配','波段'].includes(form?.type)||this.data.busy||
      this.hidden||this.data.covered||session.brand!==brand||draft.brand!==brand)return
    const i=Number(attr(e).index),sku=library.sku
    const id=draft.products.find(p=>p.sku===sku)?.images[i]
    if(!Number.isInteger(i)||!id||!library.photos[i])return
    if(files.some(f=>session.done.get(f.key)===id))return this.setData({error:'这张图已经选过了'})
    if(files.length>=(form.type==='搭配'?3:1))return this.setData({error:'请先移除要更换的图'})
    const key=++session.next
    session.done.set(key,id)
    this.setData({files:[...files,{key,sku,name:sku+' · 图 '+(i+1),path:library.photos[i]}],error:''})
  },
  pickPack(){
    const session=this.transfers
    const valid=()=>session&&session===this.transfers&&session.brand===this.data.brand&&
      this.data.form?.type==='批量录款'&&!this.data.busy&&!this.data.files.length&&!this.values.rows?.trim()
    if(!valid())return notify('请在空白的批量录款页面选择录款包')
    wx.chooseMessageFile({type:'file',count:1,extension:['zip'],success:async res=>{
      if(!valid())return
      try{
        const file=res.tempFiles?.[0]
        const fs=wx.getFileSystemManager()
        clearStaged(fs,wx.env.USER_DATA_PATH)
        const pack=await openPack(fs,file,session.brand,this.data.test)
        if(!valid())return
        const groups=parseBatch(this.data.draft,pack.rows,pack.files,'preview','preview')
        const summary=groups.map(({product:p,files})=>p.sku+'　'+p.name+'　¥'+(p.priceFen/100).toFixed(2)+'　'+files.length+' 张')
        this.values.rows=pack.rows
        session.source=file.path
        this.setData({files:pack.files.map(f=>({...f,key:++session.next})),error:'',
          form:{...this.data.form,packed:summary}})
      }catch(e){
        if(valid())this.setData({error:e instanceof Error?e.message:'无法读取录款包，请重新下载完整文件'})
      }
    },fail:e=>{
      if(valid()&&!String(e.errMsg).includes('cancel'))this.setData({error:'请从微信文件选择录款 ZIP 包'})
    }})
  },
  pickFiles(event){
    const session=this.transfers
    if(this.data.busy||!session||!this.data.form)return
    const chat=event?.currentTarget?.dataset?.source==='chat'
    const current=()=>session===this.transfers&&!this.data.busy&&this.data.form&&session.brand===this.data.brand
    const warn=error=>{if(current())this.setData({error})}
    const limit=({'波段':1,'搭配':3,'商品':24})[this.data.form.type]||Infinity
    const count=Math.min(100,limit-this.data.files.length)
    if(count<=0)return notify('请先移除要更换的图')
    wx.chooseMessageFile({...(chat?{type:'image'}:{type:'file',extension:['jpg','jpeg','png','webp']}),count,success:async r=>{
      if(!current())return
      if(!Array.isArray(r?.tempFiles)||!r.tempFiles.length)return warn('微信未返回文件，请尝试“选聊天图片”或重新选择。')
      const before=this.data.files,files=before.slice()
      if(files.length+r.tempFiles.length>limit)return warn('图片超出数量限制')
      for(const file of r.tempFiles){
        let {name,path,size}=file
        if(!path||!Number.isFinite(size)||size<=0)return warn('微信未返回有效图片，请重新选择。')
        if(files.some(f=>f.path===path))return warn('请勿重复选择同一文件')
        const key=++session.next
        if(chat){
          let info
          try{info=await new Promise((success,fail)=>wx.getImageInfo({src:path,success,fail}))}
          catch{return warn('微信无法读取这张图片，请重新选择。')}
          if(!current()||before!==this.data.files)return
          const ext=String(info.type).toLowerCase().replace(/^jpeg$/,'jpg')
          if(!/^(jpg|png|webp)$/.test(ext))return warn('请选择 JPG、PNG 或 WebP 图片。')
          const manual=this.data.form.type==='批量录款'
          files.push({path,size,key,ext,manual,name:manual?'':'photo'+key+'.'+ext})
        }else{
          if(!name||!/[.](jpe?g|png|webp)$/i.test(name))return warn('文件缺少图片后缀，请尝试“选聊天图片”。')
          files.push({name,path,size,key})
        }
      }
      this.setData({files,error:''})
    },fail:r=>{if(!String(r.errMsg).includes('cancel'))warn('微信未能选择图片，请重试或换一个选图入口。')}})
  },
  labelPhoto(e){
    if(this.data.busy)return
    const files=this.data.files.slice(),i=files.findIndex(f=>f.key===Number(attr(e).key))
    if(!files[i]?.manual)return
    const label=e.detail.value.trim()
    files[i]={...files[i],label,name:label?label+'.'+files[i].ext:''}
    this.setData({files,error:''})
  },
  clearFiles(){
    if(this.data.busy)return
    this.transfers?.done.clear()
    if(this.data.form?.packed){
      this.values.rows=''
      delete this.transfers.source
      this.setData({files:[],error:'',form:{...this.data.form,packed:null}})
      return
    }
    this.setData({files:[],error:''})
  },
  removePhoto(e){
    const i=Number(attr(e).index),files=this.data.files.slice()
    if(this.data.busy||!Number.isInteger(i)||!files[i])return
    this.transfers?.done.delete(files.splice(i,1)[0].key)
    this.setData({files,error:''})
  },
  movePhoto(e){
    const i=Number(attr(e).index),files=this.data.files.slice()
    if(this.data.busy||!Number.isInteger(i)||i<1||i>=files.length)return
    files.splice(i-1,0,files.splice(i,1)[0])
    this.setData({files})
  },
  checkUpload(session){
    if(!session||session!==this.transfers||session.brand!==this.data.brand)throw Error('录款已结束')
    if(this.hidden||this.data.covered)throw Error('录款已暂停。返回后台核对身份后，再次保存可继续上传')
  },
  async upload(files){
    if(!files.length)return []
    const session=this.transfers,result=[]
    this.checkUpload(session)
    const remaining=files.filter(f=>!session.done.has(f.key)).length
    const ids=remaining?await this.call('allocate',{count:remaining}):[]
    for(let i=0;i<files.length;i++){
      const file=files[i]
      this.checkUpload(session)
      if(session.done.has(file.key)){
        result.push(session.done.get(file.key))
        continue
      }
      const ext=file.name.split('.').pop().toLowerCase().replace('jpeg','jpg')
      if(!['jpg','png','webp'].includes(ext)||!file.size)throw Error('请选择有效图片')
      wx.showLoading({title:'上传 '+(session.done.size+1)+' / '+this.data.files.length,mask:true})
      try{
        const id=ids.shift()
        const cloudPath=folder+'/'+session.brand+'/'+id+'.'+ext
        const send=filePath=>{
          this.checkUpload(session)
          return wx.cloud.uploadFile({cloudPath,filePath})
        }
        if(session.source&&!/^[A-Za-z0-9_-]+$/.test(id))throw Error('无效图片编号')
        const {fileID}=session.source?
          await stagePhoto(wx.getFileSystemManager(),session.source,file,
            wx.env.USER_DATA_PATH+'/stalllook-'+id+'.'+ext,send):await send(file.path)
        if(!fileID)throw Error()
        session.done.set(file.key,fileID)
        result.push(fileID)
      }catch(err){
        this.checkUpload(session)
        if(session.source&&err instanceof Error&&/图片内容损坏|录款包读取不完整|图片格式和文件名不符/.test(err.message))
          throw Error(file.name+' '+err.message)
        throw Error(file.name+' 上传失败，已传 '+session.done.size+' 张。留在此页再次保存可继续上传')
      }finally{wx.hideLoading()}
    }
    return result
  },
  async save(next){
    await this.call('save',{version:this.data.version,draft:next})
    await this.load(this.data.page)
    notify('已保存草稿')
  },
  submit(){return this.run(async()=>{
    const {form,files}=this.data,v=copy(this.values),d=copy(this.data.draft)
    const session=this.transfers
      if(files.some(f=>f.manual&&!/^.+@\d{1,3}$/.test(f.label||'')))throw Error('请逐张填写款号和序号，例如 00123@1')
    const [seed]=await this.call('allocate')
    const wave=d.waves[form.wave]?.id
    if(form.type==='批量录款'){
      const groups=parseBatch(d,v.rows,files,wave,seed)
      if(!await confirm('导入 '+groups.length+' 款、'+files.length+' 张图到 '+d.brand+' 草稿？'))return
      for(const g of groups)g.product.images=await this.upload(g.files)
      d.products=groups.map(g=>g.product).concat(d.products)
    }else if(form.type==='波段'){
      const id=form.id||seed,season=v.season.trim(),number=form.number+1
      if(!season||d.waves.some(w=>w.id!==id&&w.season===season&&w.number===number))throw Error('请核对季节和波段，不能重复')
      const hero=(await this.upload(files))[0]||form.hero
      if(!hero)throw Error('请选择主图')
      replace(d.waves,'id',{id,season,number,hero})
      if(v.current||!d.current)d.current=id
    }else if(form.type==='搭配'){
      if(!v.skus.length)throw Error('请关联至少一款')
      const unrelated=files.find(f=>f.sku&&!v.skus.includes(f.sku))
      if(unrelated)throw Error('请关联图片所属款号 '+unrelated.sku+'，或移除这张图')
      const photos=files.length?await this.upload(files):form.photos
      if(!photos?.length)throw Error('请选择搭配图')
      replace(d.looks,'id',{id:form.id||seed,wave,photos,skus:v.skus,scene:!!v.scene})
    }else{
      const old=d.products.find(p=>p.sku===form.id)
      const p=product(d,old,{...v,wave,policy:policies[form.policy]},files.length?files:old?.images||[],seed)
      if(files.length)p.images=await this.upload(files)
      replace(d.products,'sku',p)
    }
    this.checkUpload(session)
    if(session.brand!==d.brand)throw Error('录款已结束')
    await this.save(d)
  })},
  remove(){this.run(async()=>{
    const {type,id}=this.data.form,d=copy(this.data.draft)
    if(type==='商品'&&d.looks.some(l=>l.skus.includes(id)))throw Error('请先解除搭配关联')
    if(!await confirm(type==='商品'?'从草稿移除此款资料？若要保留图和色码，请取消并使用「批量下架」。':'从草稿移除？发布后生效。'))return
    if(type==='商品')d.products=d.products.filter(p=>p.sku!==id)
    else if(type==='搭配')d.looks=d.looks.filter(l=>l.id!==id)
    else throw Error('请核对操作')
    await this.save(d)
  })},
  publish(){this.run(async()=>{
    if(!await confirm('发布 '+this.data.brand+' 的第 '+this.data.version+' 版？客户将看到新版内容。'))return
    await this.call('publish',{version:this.data.version,confirm:true})
    await this.load('预览发布')
    notify('已发布')
  })},
  restore(e){this.run(async()=>{
    if(!await confirm('用该版本替换当前草稿？重新发布前客户仍看到现有版本。'))return
    await this.call('restore',{id:attr(e).id,version:this.data.version})
    await this.load('预览发布')
  })},
  turn(e){this.run(()=>this.load('客户',Number(attr(e).offset)))},
  invite(e){this.run(async()=>{
    const test=this.data.test||attr(e).id==='test'
    const {code,expires}=await this.call('invite',{test})
    this.setData({code,expires:stamp(expires)})
  })},
  async codeList(offset){
    const {rows,more}=await this.call('invites',{offset})
    this.setData({codes:{more,offset,rows:rows.map(r=>({...r,issued:r.created?stamp(r.created):'早期记录',
      deadline:r.expires?stamp(r.expires):'未设置'}))}})
  },
  invites(e){this.run(()=>this.codeList(Number(attr(e).offset||0)))},
  cancelCode(e){this.run(async()=>{
    if(!await confirm('作废这个尚未使用的邀请码？'))return
    await this.call('cancelInvite',{id:attr(e).id})
    await this.codeList(this.data.codes.offset)
    notify('邀请码已作废')
  })},
  contact(){this.run(async()=>{
    const id=this.data.customer.id,epoch=this.background
    const {phone}=await this.call('contact',{customer:id})
    if(this.hidden||epoch!==this.background||this.data.customer?.id!==id)return
    clearTimeout(this.mask)
    this.setData({contactPhone:phone})
    this.mask=setTimeout(()=>this.setData({contactPhone:''}),30000)
  })},
  show(e){this.run(async()=>{
    const id=attr(e).id,c=await this.call('customer',{customer:id})
    const activity=c.activity.map(a=>({brand:a.brand,
      seen:a.events.map(v=>v.id).join('、')||'暂无',likes:a.likes.map(v=>v.id).join('、')||'暂无'}))
    this.setData({customer:{...c,id,activity}})
  })},
  correctCustomer(){return this.run(async()=>{
    const c=this.data.customer,epoch=this.background
    const current=()=>!this.hidden&&epoch===this.background&&this.data.customer?.id===c.id
    if(!c?.canCorrect||!current())return
    clearTimeout(this.mask)
    this.setData({contactPhone:''})
    const choose=itemList=>new Promise(resolve=>wx.showActionSheet({itemList,
      success:r=>resolve(r.tapIndex),fail:()=>resolve(-1)}))
    const labels=['姓氏','城市','客户类型','手机号']
    const i=await choose(labels.map(s=>'更正'+s))
    if(i<0||!current())return
    const key=['surname','city','kind','phone'][i]
    let value
    if(key==='kind'){
      const kinds=['实体店','二级批发商']
      value=kinds[await choose(kinds)]
    }else{
      const answer=await new Promise(resolve=>wx.showModal({title:'更正'+labels[i],editable:true,
        placeholderText:'请输入新的'+labels[i],success:resolve,fail:()=>resolve({})}))
      if(!answer.confirm)return
      value=answer.content?.trim()
      if(!value)throw Error('请输入新的'+labels[i])
      if(key==='phone'&&!/^1[3-9][0-9]{9}$/.test(value))throw Error('请核对新手机号')
    }
    if(!value||!current())return
    if(value===c[key])return notify('资料没有变化')
    const next=key==='phone'?'尾号 '+value.slice(-4):value
    if(!await confirm('已核实客户本人请求？将 '+c.city+' '+c.surname+'（'+c.phone+'）的'+labels[i]+
      '更正为'+next+'。两个品牌同时生效。')||!current())return
    const result=await this.call('correctCustomer',{customer:c.id,version:c.profileVersion,confirm:true,patch:{[key]:value}})
    await this.load('客户',this.data.offset)
    notify(result.changed?'已更正客户资料':'资料没有变化')
  })},
  revoke(){this.run(async()=>{
    if(!await confirm('撤销该客户两个品牌的访问权限？'))return
    await this.call('revoke',{customer:this.data.customer.id})
    await this.load('客户',this.data.offset)
  })}
})
