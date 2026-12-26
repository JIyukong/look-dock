const renderReport=require('./report')
const {album,saveOriginals}=require('./download')
const brands=['WELOVER','APECTA']
const tabs=['首页','分类','LOOK','选款单','我的']
const toast=title=>wx.showToast({title,icon:'none',duration:1900})
const dataOf=e=>e.currentTarget.dataset
const bySku=(list,sku)=>list.find(p=>p.sku===sku)
const fileKey=url=>url.split('?')[0]
const checkmarks=(detail,files)=>detail.images.map(url=>files.some(f=>f.sku===detail.sku&&f.key===fileKey(url)))
const syncLabel=(at,freshness)=>at?(freshness&&freshness!=='ready'?'库存待核 · 上次更新 ':'库存更新 ')+new Date(at+8*3600000).toISOString().slice(5,16).replace('T',' '):'库存待核'
const card=({sku,images,price,colors,status,liked})=>({sku,images:[images[0]],price,colors,status,liked})
const thumbnail=({sku,images})=>({sku,images:[images[0]]})
const weekNumber=t=>Math.floor((t+8*3600000+3*86400000)/604800000)
const weekLabel=id=>new Date((id*7-3)*86400000).toISOString().slice(0,10).replace(/-/g,'.')
function weekly(products,looks,current,id){
  const weeks=[...new Set([current,...products.map(p=>weekNumber(p.first)),...looks.map(l=>weekNumber(l.first))])]
    .sort((a,b)=>b-a).map(n=>({id:n,label:n===current?'本周':n===current-1?'上周':weekLabel(n)}))
  const activeWeek=weeks.some(w=>w.id===id)?id:current
  const recent=looks.filter(l=>weekNumber(l.first)===activeWeek).map((l,i)=>({...l,no:String(i+1).padStart(2,'0')}))
  const fresh=products.filter(p=>weekNumber(p.first)===activeWeek).map(card)
  return {weeks,activeWeek,recent,fresh}
}

function decorate(source, activeWave) {
  const liked=(kind,id)=>source.likes.some(l=>l.kind===kind&&l.id===id)
  const products=source.products.map(p=>{
    const colors=[], variants=p.variants
    variants.forEach(v=>{if(!colors.some(c=>c.color===v.color))colors.push({color:v.color,hex:v.hex})})
    const status=variants.every(v=>v.status===variants[0].status)?variants[0].status:
      variants.some(v=>v.count===null)?'需档口确认':variants.some(v=>v.count===0)?'部分缺货':'现货'
    const specs=colors.map(c=>c.color).join(' / ')+'　'+[...new Set(variants.map(v=>v.size))].join(' / ')
    return {...p,colors,status,price:p.priceFen/100,liked:liked('item',p.sku),specs}
  })
  const looks=source.looks.map(l=>({...l,items:l.skus.map(s=>thumbnail(bySku(products,s))),liked:liked('look',l.id)}))
  const wave=source.waves.find(w=>w.id===activeWave)||source.waves.find(w=>w.id===source.current)
  const waveLooks=looks.filter(l=>l.wave===wave.id)
  const fold=waveLooks.slice(0,4).map(l=>({id:'look:'+l.id,cover:l.photos[0]}))
  for(const p of products){
    if(fold.length>=4)break
    if(p.wave===wave.id&&!fold.some(f=>fileKey(f.cover)===fileKey(p.images[0])))
      fold.push({id:'item:'+p.sku,cover:p.images[0]})
  }
  const numbered=arr=>arr.map((l,i)=>({...l,no:String(i+1).padStart(2,'0')}))
  const salesReady=source.freshness==='ready'&&source.synced&&weekNumber(source.synced)===source.currentWeek
  return {products,looks,wave,syncLabel:syncLabel(source.synced,source.freshness),album:numbered(waveLooks),
    hotEmpty:salesReady?'暂无本周出货记录':'本周出货数据待更新',
    singles:products.filter(p=>p.wave===wave.id&&source.singles.includes(p.sku)).map(card),
    scenes:waveLooks.filter(l=>l.scene),fold,
    likedLooks:numbered(looks.filter(l=>l.liked)),likedItems:products.filter(p=>p.liked).map(card),
    categories:['全部',...new Set(products.map(p=>p.category))]}
}

Page({
  data:{brands,tabs,brand:brands[0],page:'首页',stage:'loading',kinds:['实体店','二级批发商'],
    kind:'',bar:48,top:0,cat:'全部',hotCat:'全部',search:'',mine:'整套收藏',mineTabs:['整套收藏','单品收藏','历史选款单'],
    cart:[],position:0,downloads:[]},
  onLoad(){
    const rect=wx.getMenuButtonBoundingClientRect()
    this.setData({top:rect.top,bar:rect.height+10})
    this.stack=[]
    this.start()
  },
  onShow(){
    if(getApp().ready&&wx.cloud?.callFunction)this.checkAdmin()
    if(this.data.stage==='ready')this.renew(true)
    clearInterval(this.refreshTimer)
    this.refreshTimer=setInterval(()=>this.renew(false),60000)
  },
  onHide(){clearInterval(this.refreshTimer)},
  onUnload(){clearInterval(this.refreshTimer);this.version=(this.version||0)+1},
  async renew(resumed,force=false){
    if(this.busy||this.renewing||this.data.stage!=='ready')return
    const version=this.version
    const writes=this.writes
    this.renewing=true
    try{
      const newWeek=resumed&&this.visitWeek!==weekNumber(Date.now())
      if(!force&&!newWeek&&Date.now()-this.fetchedAt<7*60000){
        if(resumed){
          const session=await this.request('session')
          if(!session.registered)throw Object.assign(new Error('请重新验证身份'),{code:'LOGIN'})
        }
        return
      }
      const next=await this.request('browse',{passive:!resumed})
      if(version!==this.version||writes!==this.writes||this.busy||this.data.stage!=='ready')return
      this.gallery=null
      this.source=next
      if(resumed)this.visitWeek=next.currentWeek
      this.fetchedAt=Date.now()
      this.present(this.data.page==='首页'?next.current:this.data.wave.id)
      this.setData({cart:next.cart})
      if(this.data.page==='搭配选款'){
        const origin=this.data.origin
        const look=origin&&this.looks.find(l=>l.id===origin)
        const items=this.data.items.map(p=>{
          const current=bySku(this.products,p.sku)
          return {...(current||p),images:current?.images||[],variants:p.variants.map(v=>{
            const updated=current?.variants.find(n=>n.id===v.id)
            const change=this.editing[v.id]
            const qty=change?.qty??next.cart.find(line=>line.id===v.id)?.qty??''
            const removed=origin&&!look?.skus.includes(p.sku)
            if(!updated||removed)return {...v,qty,count:null,blocked:true,status:updated?'搭配已调整':'已下架',
              pendingRemoval:change?.qty>0,hint:updated?'请从当前搭配重新选款':qty?'该规格已下架，已保存的数量请到选款单移除':''}
            return {...updated,qty,hint:this.hint(updated,qty),pendingRemoval:updated.blocked&&change?.qty>0}
          })}
        })
        this.setData({items})
      }
    }catch(e){if(version===this.version)this.failed(e)}
    finally{this.renewing=false}
  },
  present(wave){
    const {products,looks,...view}=decorate(this.source,wave)
    this.products=products
    this.looks=looks
    const selected=this.data.page==='本周上新'?this.data.activeWeek:this.source.currentWeek
    this.setData({...view,waves:this.source.waves,...weekly(products,looks,this.source.currentWeek,selected)})
    this.filter()
    if(this.data.page==='商品详情'&&this.data.detail){
      const current=bySku(products,this.data.detail.sku)
      if(current){
        this.setData(this.detailData(current))
        if(this.data.photoState==='loading')this.loadPhotos(false)
      }
      else {this.stack=[];this.changePage('分类',{tab:'分类'});toast('该款已下架')}
    }
  },
  async start(){
    if(!getApp().ready)return this.setData({stage:'error',message:'测试环境待绑定'})
    this.setData({stage:'loading'})
    try {
      const session=await this.request('session')
      this.setData({sandbox:!!session.sandbox})
      if(!session.registered)return this.setData({stage:'invite'})
      await this.loadBrand(this.data.brand)
    }catch(e){this.failed(e)}
  },
  async request(action,params={},brand=this.data.brand){
    const epoch=this.authEpoch
    // A refresh started before a write can arrive after it, even if the write response was lost.
    if(action==='select'||action==='favorite')this.writes=(this.writes||0)+1
    if(action==='browse')params={...params,coversOnly:true}
    const {result}=await wx.cloud.callFunction({name:'stallShowroom',data:{...params,brand,action}})
    if(epoch!==this.authEpoch)throw Object.assign(new Error('会话已失效'),{code:'EXPIRED'})
    if(!result.ok)throw Object.assign(new Error(result.message),{code:result.code})
    return result.data
  },
  async checkAdmin(){
    const token=this.adminCheck={}
    this.setData({administrator:false})
    try{
      const {result}=await wx.cloud.callFunction({name:'stallOperations',data:{action:'adminAccess'}})
      if(token===this.adminCheck&&result?.ok&&result.data===true)this.setData({administrator:true})
    }catch{}
  },
  failed(e){
    if(e.code==='EXPIRED')return
    const message=e.code?e.message:'连接失败，请稍后重试'
    if(['REVOKED','LOGIN','MAINTENANCE'].includes(e.code)){
      this.registration=null
      this.source=null
      this.gallery=null
      this.photoRequest=null
      this.products=[]
      this.looks=[]
      this.editing={}
      this.authEpoch=(this.authEpoch||0)+1
      this.version=(this.version||0)+1
      this.stack=[]
      this.setData({stage:'error',message,kind:'',cart:[],history:[],report:null,detail:null,album:[],downloads:[],preview:'',sheets:[],savedSheets:0,
        items:[],related:[],wave:null,waves:[],fresh:[],recent:[],weeks:[],singles:[],fold:[],scenes:[],results:[],
        likedItems:[],likedLooks:[],categories:[],hot:[],checkedImages:[],search:'',origin:'',syncLabel:''})
    }else if(this.data.stage==='loading') this.setData({stage:'error',message})
    else toast(message)
  },
  chooseKind(e){this.setData({kind:this.data.kinds[e.detail.value]})},
  privacy(){
    const content=this.data.sandbox?
      '隔离测试只使用微信身份核对测试资格，保存测试收藏、选款和报单，不计入客户回访。请勿上传真实客户资料。':
      '我们用微信身份和邀请码核对准入，用姓氏、城市、客户类型及手机号联系拿货。两个品牌共用客户资料，收藏、选款和报单分开保存。管理员可查看近期浏览和收藏，跟进选款需求。\n\n主动保存图片时才申请写入相册。需要查询、更正或删除资料，请通过发来邀请码的档口微信联系我们。'
    wx.showModal({title:'资料使用说明',content,cancelText:'关闭',confirmText:'查看指引',success:({confirm})=>{
      if(!confirm)return
      if(typeof wx.openPrivacyContract!=='function')return toast('请升级微信后查看隐私保护指引')
      wx.openPrivacyContract({fail:()=>toast('指引暂时无法打开，请联系档口')})
    }})
  },
  registrationField(e){
    const key=dataOf(e).key
    this.registration=this.registration||{}
    if(key==='agree')this.registration.consent=e.detail.value.includes('yes')
    else if(['code','surname','city','phone'].includes(key))this.registration[key]=e.detail.value.trim()
  },
  async register(){
    if(this.busy||this.data.stage!=='invite')return
    const values=this.registration||{}
    if(!values.consent)return toast('请先阅读并同意信息使用说明')
    if(!values.code)return toast('请输入邀请码')
    if(!this.data.sandbox&&(!values.city||!values.surname||!values.phone||!this.data.kind))return toast('请填写完整资料')
    this.busy=true
    this.setData({busy:true})
    try {
      await this.request('register',this.data.sandbox?{code:values.code,consent:true}:{...values,kind:this.data.kind})
      this.registration=null
      this.setData({kind:''})
      await this.loadBrand(this.data.brand)
    }catch(err){this.failed(err)}finally{this.busy=false;this.setData({busy:false})}
  },
  async loadBrand(brand){
    const version=this.version=(this.version||0)+1
    this.setData({brand,stage:'loading'})
    try{
      const source=await this.request('browse',{},brand)
      if(version!==this.version)return
      this.gallery=null
      this.source=source
      this.visitWeek=source.currentWeek
      this.fetchedAt=Date.now()
      this.stack=[]
      this.scroll=0
      this.setData({cart:source.cart,stage:'ready',brand,
        page:'首页',tab:'首页',position:0,cat:'全部',hotCat:'全部',search:'',history:[],report:null,preview:'',sheets:[],savedSheets:0,downloads:[]})
      this.present()
    }catch(e){if(version===this.version)this.failed(e)}
  },
  switchBrand(e){if(!this.busy&&this.data.stage==='ready')this.loadBrand(dataOf(e).id)},
  filter(){
    const {cat,search,hotCat}=this.data
    const products=this.products
    this.setData({results:products.filter(p=>(cat==='全部'||p.category===cat)&&p.sku.toUpperCase().includes(search.toUpperCase())).map(card),
      hot:this.source.hot.map(s=>bySku(products,s)).filter(p=>p&&(hotCat==='全部'||p.category===hotCat)).slice(0,4).map(card)})
  },
  search(e){this.setData({search:e.detail.value.trim()});this.filter()},
  category(e){const {key,id}=dataOf(e);this.setData({[key]:id});this.filter()},
  onScroll(e){this.scroll=e.detail.scrollTop},
  changePage(page,extra={},position=0){
    this.setData({...extra,page,position:this.scroll||0},()=>this.setData({position}))
    this.scroll=position
  },
  tab(e){
    if(this.busy)return
    this.stack=[]
    const tab=dataOf(e).id
    if(tab==='首页'&&this.data.wave.id!==this.source.current)this.present()
    this.changePage(tab,{tab,mine:'整套收藏'})
  },
  push(page,extra={}){
    this.stack.push({page:this.data.page,position:this.scroll||0,weekId:this.data.activeWeek,
      detail:this.data.detail||null,related:this.data.related||[]})
    this.changePage(page,extra)
  },
  back(){
    if(this.busy)return
    if(!this.stack.length)return
    const {page,position,weekId,...extra}=this.stack.pop()
    if(page==='本周上新')Object.assign(extra,weekly(this.products,this.looks,this.source.currentWeek,weekId))
    if(page==='首页'&&this.data.wave.id!==this.source.current)this.present()
    if(page==='商品详情'&&extra.detail){
      const p=bySku(this.products,extra.detail.sku)
      if(!p){this.stack=[];this.changePage('分类',{tab:'分类'});return}
      Object.assign(extra,this.detailData(p))
    }
    this.changePage(page,extra,position)
    if(page==='商品详情'&&this.data.photoState==='loading')this.loadPhotos(false)
  },
  open(e){
    const page=dataOf(e).id
    this.push(page,page==='本周上新'?weekly(this.products,this.looks,this.source.currentWeek,this.source.currentWeek):{})
  },
  week(e){
    this.setData(weekly(this.products,this.looks,this.source.currentWeek,Number(dataOf(e).id)))
  },
  wave(e){this.present(dataOf(e).id)},
  detailData(detail){
    if(this.gallery?.sku===detail.sku)detail={...detail,images:this.gallery.images,
      colorIndex:this.gallery.colorIndex===undefined?detail.colorIndex:this.gallery.colorIndex}
    const date=new Date(detail.first+8*3600000).toISOString().slice(0,10)
    const related=this.looks.filter(l=>l.skus.includes(detail.sku))
    return {detail:{...detail,date},missingPhotos:[],photoState:detail.imageCount>detail.images.length?'loading':'ready',checkedImages:checkmarks(detail,this.data.downloads),
      related:related.map(l=>({...l,no:String(this.looks.indexOf(l)+1).padStart(2,'0')}))}
  },
  detail(e){
    const sku=dataOf(e).id
    const detail=bySku(this.products,sku)
    if(!detail)return toast('该款已下架')
    this.push('商品详情',{...this.detailData(detail),materialsOpen:false})
    if(this.data.photoState==='loading')return this.loadPhotos(true)
    return this.request('view',{kind:'item',id:sku}).catch(err=>this.failed(err))
  },
  imageFailed(e){
    if(this.data.stage!=='ready')return
    const {sku,url,index}=dataOf(e)
    if(!url)return
    if(this.data.page==='商品详情'){
      const p=this.data.detail
      if(p?.sku===sku&&p.images[index]===url)this.setData({['missingPhotos['+index+']']:true})
      return
    }
    const changes={}
    for(const key of ['hot','results','singles','fresh','likedItems']){
      const i=this.data[key]?.findIndex(p=>p.sku===sku&&p.images[0]===url)
      if(i>=0)changes[key+'['+i+'].missing']=true
    }
    if(Object.keys(changes).length)this.setData(changes)
  },
  retryImages(){return this.renew(false,true)},
  retryPhotos(){return this.fetchedAt?this.loadPhotos(false):this.renew(false)},
  async loadPhotos(view){
    const sku=this.data.detail.sku,source=this.source
    if(this.photoRequest?.source===source&&this.photoRequest?.sku===sku)return
    const request=this.photoRequest={source,sku}
    const current=()=>this.photoRequest===request&&this.source===source&&this.data.stage==='ready'&&
      this.data.page==='商品详情'&&this.data.detail?.sku===sku
    this.setData({photoState:'loading'})
    try{
      const [latest]=await this.request('gallery',{skus:[sku],view})
      if(!current())return
      if(!latest||fileKey(latest.images[0])!==fileKey(this.data.detail.images[0])||
        latest.images.length!==this.data.detail.imageCount){
        this.fetchedAt=0
        this.setData({photoState:'error'})
        toast('商品图片已变更，请刷新')
        return
      }
      this.gallery=latest
      this.setData(this.detailData(bySku(this.products,sku)))
    }catch(e){
      if(current())this.setData({photoState:'error'})
      if(current()||['REVOKED','LOGIN','MAINTENANCE'].includes(e.code))this.failed(e)
    }finally{if(this.photoRequest===request)this.photoRequest=null}
  },
  async favorite(e){
    if(this.busy)return
    const {id,kind}=dataOf(e)
    this.busy=true
    try {
      const on=!this.source.likes.some(l=>l.kind===kind&&l.id===id)
      this.source.likes=await this.request('favorite',{id,kind,on})
      this.present(this.data.wave.id)
      toast(on?'已收藏':'已取消收藏')
    }catch(err){this.failed(err)}finally{this.busy=false}
  },
  choose(e){
    const {look,sku}=dataOf(e)
    if(sku&&!bySku(this.products,sku))return toast('商品已下架')
    const list=look?this.looks.find(l=>l.id===look)?.skus.map(s=>bySku(this.products,s)):
      sku?[bySku(this.products,sku)]:this.products.filter(p=>p.liked)
    if(!list?.length)return toast('搭配已更新，请重新选择')
    this.editing={}
    const items=list.map(p=>({...p,variants:p.variants.map(v=>{
      const current=this.data.cart.find(r=>r.id===v.id)
      return {...v,qty:current?current.qty:'',hint:current?.warning||''}
    })}))
    this.push('搭配选款',{items,origin:look||''})
  },
  hint(v,qty){
    const gap=v.count===null?null:qty-v.count
    return qty&&gap===null?'需档口确认':gap>0?(v.closed?'超出部分无法预订，请调整数量或联系档口':'预计 '+gap+' 件需预订，能否接单请微信确认'):''
  },
  inputQty(e){
    this.changeQty(e,Number(e.detail.value))
  },
  stepQty(e){
    const {i,j,step}=dataOf(e),v=this.data.items[i].variants[j]
    const qty=(this.editing[v.id]?.qty??Number(v.qty))+Number(step)
    this.changeQty(e,qty)
  },
  changeQty(e,qty){
    const {i,j}=dataOf(e),v=this.data.items[i].variants[j]
    if(v.blocked||this.busy||!Number.isInteger(qty)||qty<0||qty>9999)return
    if(!qty&&!this.data.cart.some(r=>r.id===v.id))delete this.editing[v.id]
    else this.editing[v.id]={id:v.id,qty,look:this.data.origin}
    const path='items['+i+'].variants['+j+']'
    this.setData({[path+'.qty']:qty||'',[path+'.hint']:this.hint(v,qty)})
  },
  discardChange(e){
    if(this.busy)return
    const id=dataOf(e).id
    const row=this.data.items.flatMap(p=>p.variants).find(v=>v.id===id)
    if(!row?.pendingRemoval)return
    delete this.editing[id]
    const qty=this.data.cart.find(line=>line.id===id)?.qty??''
    this.setData({items:this.data.items.map(p=>({...p,variants:p.variants.map(v=>
      v.id===id?{...v,qty,pendingRemoval:false,hint:qty?'已保存的数量请到选款单移除':''}:v)}))})
  },
  async save(){
    if(this.busy)return
    if(this.data.items.some(p=>p.variants.some(v=>v.pendingRemoval)))return toast('请先取消失效规格的本次填写')
    const changes=Object.values(this.editing)
    if(!changes.length)return toast('请填写数量')
    let recheck=false
    this.busy=true
    try{
      this.setData({busy:true})
      const cart=await this.request('select',{changes})
      this.setData({cart,items:this.data.items.map(p=>({...p,variants:p.variants.map(v=>{
        const row=cart.find(r=>r.id===v.id)
        return {...v,qty:row?.qty||'',hint:row?.warning||''}
      })}))})
      this.editing={}
      toast('已选好')
    }catch(err){recheck=err.code==='INVALID';this.failed(err)}
    finally{this.busy=false;this.setData({busy:false})}
    if(recheck)await this.renew(false,true)
  },
  async remove(e){
    if(this.busy)return
    this.busy=true
    try{this.setData({cart:await this.request('select',{changes:[{id:dataOf(e).id,qty:0}]})})}
    catch(err){this.failed(err)}finally{this.busy=false}
  },
  async receipt(e){
    if(this.busy)return
    this.busy=true
    const id=dataOf(e).id
    let recheck=false
    try {
      const report=id?{...await this.request('receipt',{id}),id}:await this.request('report')
      this.push('报单图片',{report,preview:'',sheets:[],sheet:0,savedSheets:0,fromHistory:!!id})
      wx.nextTick(()=>this.draw())
    }catch(err){recheck=err.code==='RECHECK';this.failed(err)}finally{this.busy=false}
    if(recheck)await this.renew(false,true)
  },
  async retryReport(){
    if(this.busy||this.drawing||this.data.page!=='报单图片')return
    const {id}=this.data.report
    this.busy=true
    this.setData({drawing:true})
    try{
      const report=await this.request('receipt',{id})
      this.setData({report:{...report,id},preview:'',sheets:[],sheet:0,savedSheets:0})
      wx.nextTick(()=>this.draw())
    }catch(err){this.setData({drawing:false});this.failed(err)}
    finally{this.busy=false}
  },
  draw(){
    if(this.data.page!=='报单图片'||!this.data.report)return
    const report=this.data.report
    if(this.drawing===report)return
    this.drawing=report
    const current=()=>this.drawing===report&&this.data.report===report&&this.data.page==='报单图片'
    this.setData({drawing:true})
    this.createSelectorQuery().select('#receipt').node().exec(async res=>{
      try{
        if(!current()||!res[0]?.node)return
        const sheets=await renderReport.pages(res[0].node,report,current)
        if(current())this.setData({preview:sheets[0],sheets})
      }catch(err){if(current())toast('生成图片失败，请重试')}
      finally{if(this.drawing===report){this.drawing=null;this.setData({drawing:false})}}
    })
  },
  turnSheet(e){
    const sheet=this.data.sheet+Number(dataOf(e).step)
    if(!this.busy&&this.data.sheets[sheet])this.setData({sheet,preview:this.data.sheets[sheet]})
  },
  async saveImage(){
    const {report,sheets,savedSheets}=this.data
    if(this.busy||!report||!sheets?.length||this.data.page!=='报单图片')return
    const version=this.version
    const current=()=>version===this.version&&this.data.report===report&&this.data.page==='报单图片'
    this.busy=true
    let i=savedSheets===sheets.length?0:savedSheets
    try{
      const allowed=await album(current)
      if(!current())return
      if(!allowed)return toast('未获授权，图片未保存')
      for(;i<sheets.length;i++){
        if(!current())return
        if(sheets.length>1)wx.showLoading({title:'保存 '+(i+1)+' / '+sheets.length,mask:true})
        try{
          await new Promise((success,fail)=>wx.saveImageToPhotosAlbum({filePath:sheets[i],success,fail}))
        }finally{if(sheets.length>1)wx.hideLoading()}
      }
      if(current()){
        this.setData({savedSheets:0})
        toast(sheets.length>1?'已保存全部 '+sheets.length+' 张':'已保存')
      }
    }catch{
      if(current()){
        this.setData({savedSheets:i})
        toast(i?'已保存 '+i+' 张，请继续保存':'保存失败，请检查相册权限')
      }
    }finally{this.busy=false}
  },
  toggleImage(e){
    if(this.busy)return
    const sku=this.data.detail.sku
    const key=fileKey(this.data.detail.images[dataOf(e).index])
    const downloads=this.data.downloads.filter(f=>f.sku!==sku||f.key!==key)
    if(downloads.length===this.data.downloads.length)downloads.push({sku,key})
    this.setData({downloads,checkedImages:checkmarks(this.data.detail,downloads)})
  },
  zoomOriginal(e){
    const urls=this.data.detail.images
    const current=urls[Number(dataOf(e).index)]
    if(current)wx.previewImage({current,urls})
  },
  materials(){
    if(this.data.photoState==='error')return this.retryPhotos()
    if(this.data.photoState!=='ready')return toast('正在加载本款原图')
    this.setData({materialsOpen:true,materialTop:0})
  },
  hideMaterials(){if(!this.busy)this.setData({materialsOpen:false})},
  async originals(e){
    if(this.busy)return
    const {detail,downloads}=this.data
    if(dataOf(e).id==='all'&&this.data.photoState!=='ready')return toast('请等待本款原图加载完成')
    const chosen=dataOf(e).id==='all'?detail.images.map(url=>({sku:detail.sku,key:fileKey(url)})):downloads
    if(!chosen.length)return toast('请先选择图片')
    const version=this.version,page=this.data.page
    const current=()=>version===this.version&&this.data.page===page&&this.data.detail?.sku===detail.sku
    this.busy=true
    try{
      const skus=[...new Set(chosen.map(f=>f.sku))],latest=[]
      for(let i=0;i<skus.length;i+=5){
        latest.push(...await this.request('gallery',{skus:skus.slice(i,i+5)}))
        if(!current())return
      }
      const urls=chosen.map(f=>bySku(latest,f.sku)?.images.find(url=>fileKey(url)===f.key))
      if(urls.some(u=>!u)||(dataOf(e).id==='all'&&latest[0]?.images.length!==chosen.length)){
        const remaining=downloads.filter(f=>!skus.includes(f.sku)||bySku(latest,f.sku)?.images.some(url=>fileKey(url)===f.key))
        this.setData({downloads:remaining,checkedImages:checkmarks(this.data.detail,remaining),photoState:'error'})
        this.fetchedAt=0
        return toast('商品素材有变化，请重新选择')
      }
      const result=await saveOriginals(urls,(i,n)=>wx.showLoading({title:'保存 '+i+' / '+n,mask:true}),current)
      wx.hideLoading()
      if(!current()||result.cancelled)return
      if(result.denied)return toast('未获授权，图片未保存')
      const pending=chosen.filter((_,i)=>result.failed.includes(urls[i]))
      const rest=downloads.filter(a=>!chosen.some(b=>a.sku===b.sku&&a.key===b.key))
      this.setData({downloads:rest.concat(pending),checkedImages:checkmarks(this.data.detail,rest.concat(pending))})
      if(!pending.length)this.setData({materialsOpen:false})
      toast(pending.length?'有图片未保存，请重试所选':'已保存至相册')
    }catch(err){wx.hideLoading();if(current()||['REVOKED','LOGIN','MAINTENANCE'].includes(err.code))this.failed(err)}finally{this.busy=false}
  },
  copyText(){wx.setClipboardData({data:this.data.report.confirmation})},
  async repeat(){
    if(this.busy)return
    this.busy=true
    const changes=this.data.report.rows.map(({id,qty})=>({id,qty}))
    try{
      const cart=await this.request('select',{changes})
      this.setData({cart})
      toast('已选好')
    }catch(err){this.failed(err)}finally{this.busy=false}
  },
  async mine(e){
    const mine=dataOf(e).id
    this.setData({mine})
    if(mine==='历史选款单'){
      const brand=this.data.brand
      try{
        const history=await this.request('history')
        if(this.data.brand===brand)this.setData({history:history.map(h=>({...h,date:new Date(h.created).toLocaleString()}))})
      }catch(err){this.failed(err)}
    }
  }
})
