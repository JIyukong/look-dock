'use strict'
const $=q=>document.querySelector(q), section=$('section'), dialog=$('dialog')
const brands=['WELOVER','APECTA']
const menus={edit:['商品管理','穿搭画册','波段设置','预览发布','历史版本'],clients:['客户管理','每周回访'],sync:['数据同步']}
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const btn=(text,action,id='',cls='')=>'<button type="button" class="'+cls+'" data-action="'+action+'" data-id="'+escape(id)+'">'+escape(text)+'</button>'
const options=(pairs,current)=>pairs.map(([id,text])=>'<option value="'+escape(id)+'" '+(id===current?'selected':'')+'>'+escape(text)+'</option>').join('')
const stamp=n=>new Date(n).toLocaleString('zh-CN')
const field=(title,key,value='',type='text',attr='required')=>'<label>'+title+'<input name="'+key+'" type="'+type+'" value="'+escape(value)+'" '+attr+'></label>'
const files=(title,multi=true)=>'<label>'+title+'<input name="files" type="file" accept="image/png,image/jpeg,image/webp" '+(multi?'multiple':'')+'></label>'
const empty=text=>'<div class="empty">'+text+'</div>'
const policies=[['ask','需确认'],['open','可预订'],['closed','不接预订']]
let brand=brands[0],page,available=[],draft,version,published,urls={},timer,working=false
const call=(action,data={})=>gateway.call({brand,action,...data})
const img=id=>'<img loading="lazy" src="'+escape(urls[id]||'')+'" alt="素材">'
const uid=()=>crypto.randomUUID().replaceAll('-','')
function notify(text){
  const target=dialog.open?dialog.querySelector('.error'):$('#toast')
  clearTimeout(timer)
  $('#toast').textContent=''
  target.textContent=text
  timer=setTimeout(()=>{target.textContent=''},4200)
}
async function run(fn){
  if(working)return
  working=true
  document.body.setAttribute('aria-busy','true')
  try{await fn()}catch(e){
    if(['LOGIN','DENIED','MAINTENANCE'].includes(e.code)){
      maskContact()
      login()
    }
    notify(e.message||'操作失败，请重试')
  }
  finally{working=false;document.body.removeAttribute('aria-busy')}
}
function modal(title,body,submit,confirm='保存草稿'){
  dialog.innerHTML='<div class="bar"><h2>'+title+'</h2>'+btn('关闭','close')+'</div><form>'+body+
    '<p class="error warn"></p>'+(submit?'<div class="actions"><button class="primary">'+confirm+'</button></div>':'')+'</form>'
  dialog.querySelector('form').onsubmit=e=>{
    e.preventDefault()
    if(submit)run(()=>submit(new FormData(e.target)))
  }
  if(!dialog.open)dialog.showModal()
}
dialog.oncancel=e=>{if(working)e.preventDefault()}
let maskTimer,privacyEpoch=0
function maskContact(){
  privacyEpoch++
  const phone=dialog.querySelector('[name="newPhone"]')
  if(phone)phone.value=''
  clearTimeout(maskTimer)
  const display=dialog.querySelector('[data-contact]')
  if(display)display.textContent=display.dataset.contact
  const button=dialog.querySelector('[data-action="contact"]')
  if(button)button.hidden=false
}
dialog.addEventListener('close',()=>{
  maskContact()
  if(!dialog.open)dialog.replaceChildren()
})
document.addEventListener('visibilitychange',()=>{if(document.hidden)maskContact()})
function bar(note,buttons=''){
  return '<div class="bar"><div><h1>'+page+'</h1><small>'+escape(note)+'</small></div><div class="tools">'+buttons+'</div></div>'
}
function stockAlerts(alerts=[]){
  const box=$('#stockAlerts')
  box.textContent=alerts.join('\n')
  box.hidden=!alerts.length
}
function login(){
  stockAlerts()
  dialog.close()
  $('nav').innerHTML=$('header').innerHTML=$('#account').innerHTML=''
  draft=null;urls={}
  if(gateway.pair){
    section.innerHTML='<div class="login"><h1>店主微信登录</h1><p>在本机获取配对码，打开小程序管理后台的「电脑登录」，选择「授权我的电脑」。</p><strong id="pairCode"></strong><p id="pairHint"></p><button class="primary" id="pair">获取配对码</button><button id="verified" hidden>已授权，进入后台</button></div>'
    const code=$('#pairCode'),hint=$('#pairHint'),enter=$('#verified')
    $('#pair').onclick=()=>run(async()=>{
      const result=await gateway.pair()
      code.textContent=result.code
      hint.textContent='3 分钟内有效，请勿转发。重新获取后旧码失效。'
      enter.hidden=false
    })
    enter.onclick=()=>run(async()=>{
      try{await start()}catch(e){
        if(e.code==='LOGIN'&&code.isConnected)throw Error('尚未收到授权。请在微信确认，配对码到期后可重新获取。')
        throw e
      }
    })
    return
  }
  section.innerHTML='<form class="login"><h1>管理员登录</h1>'+field('管理员账号','username')+field('密码','password','','password')+
    '<button class="primary">登录</button></form>'
  $('.login').onsubmit=e=>{
    e.preventDefault()
    const form=new FormData(e.target)
    run(async()=>{await gateway.login(form.get('username'),form.get('password'));await start()})
  }
}
async function start(){
  const {roles,alerts}=await call('session',{stockAlerts:true})
  stockAlerts(alerts)
  available=roles.flatMap(role=>menus[role]||[])
  if(!available.length)throw Error('该账号没有工作台权限')
  page=available[0]
  $('#account').innerHTML=(gateway.demo?'本机演示 · 重启后重置':btn('退出登录','logout'))
  await load()
}
async function load(){
  const next=available.includes('商品管理')?await call('draft'):null
  if(next){
    draft=next.draft;version=next.version;published=next.published
    await hydrate()
  }
  await render()
}
async function hydrate(){
  const all=[...new Set([...draft.waves.map(w=>w.hero),...draft.products.flatMap(p=>p.images),...draft.looks.flatMap(l=>l.photos)])]
  urls={}
  if(gateway.demo){for(const f of all)urls[f]=f;return}
  for(let i=0;i<all.length;i+=50)Object.assign(urls,await call('images',{files:all.slice(i,i+50)}))
}
async function save(next){
  const result=await call('save',{version,draft:next})
  version=result.version
  draft=next
  dialog.close()
  await hydrate()
  await render()
  notify('已保存草稿，发布后客户可见')
}
function listProducts(search=''){
  const filtered=draft.products.filter(p=>[p.sku,p.name,p.category].join(' ').toLowerCase().includes(search.toLowerCase()))
  $('#products').innerHTML=filtered.map(p=>'<article class="tile">'+img(p.images[0])+'<span class="badge">'+escape(p.category)+'</span><div class="line"><b>'+
    (p.offline?'【下架】':'')+escape(p.sku)+'　'+escape(p.name)+'</b>'+btn('编辑','product',p.sku)+'</div><small>¥'+p.priceFen/100+'　·　'+p.variants.length+' 个规格</small></article>').join('')||empty('暂无商品')
}
function lookTiles(looks,edit){
  return '<div class="tiles wide">'+looks.map((l,i)=>'<article class="tile"><div class="pair'+(l.photos.length===3?' triptych '+['left','right','trio'][i%3]:'')+'">'+
    l.photos.map(img).join('')+
    '</div><div class="line"><b>LOOK '+String(i+1).padStart(2,'0')+'</b>'+(edit?btn('编辑','look',l.id):'')+'</div><small>'+escape(l.skus.join(' / '))+'</small></article>').join('')+'</div>'
}
async function render(){
  $('#toast').textContent=''
  $('nav').innerHTML=available.map(name=>btn(name,'nav',name,page===name?'on':'')).join('')
  $('header').innerHTML='<div class="line">'+brands.map(b=>btn(b,'brand',b,brand===b?'on':'')).join('')+'</div><div class="tools">'+
    (gateway.demo?'<span class="badge">本地示例 · 不影响线上</span>':'')+(draft?'<small>V'+version+(published===version?'　已发布':'　草稿')+'</small>':'')+btn('重新载入','reload')+'</div>'
  section.innerHTML=empty('正在加载…')
  if(page==='商品管理'){
    section.innerHTML=bar('共 '+draft.products.length+' 款　·　首图用于分类和报单',btn('批量下架','takeOff')+btn('重新上架','putBack')+btn('批量录款','batch')+btn('新增商品','product','','primary'))+
      '<div class="tools"><input id="search" type="search" placeholder="搜索款号、品类或品名"></div><div id="products" class="tiles"></div>'
    $('#search').oninput=e=>listProducts(e.target.value)
    listProducts()
  }else if(page==='穿搭画册'){
    section.innerHTML=bar('用同品牌自售款组成穿搭。新穿搭发布后置顶。',btn('新增穿搭','look','','primary'))+lookTiles(draft.looks,true)
  }else if(page==='波段设置'){
    section.innerHTML=bar('每季三个波段，可设置当前首页主图。',btn('新增波段','wave','','primary'))+
      '<div class="tiles">'+draft.waves.map(w=>'<article class="tile">'+img(w.hero)+(w.id===draft.current?'<span class="badge">当前波段</span>':'')+'<div class="line">'+
        escape(w.season)+' · 第 '+w.number+' 波段'+btn('编辑','wave',w.id)+'</div></article>').join('')+'</div>'
  }else if(page==='预览发布'){
    if(!version){section.innerHTML=empty('请先建立波段并保存商品');return}
    section.innerHTML=bar('发布校验中')
    const p=await call('preview',{version})
    section.innerHTML=bar('当前品牌 '+brand+'　·　V'+version,(published===version?'已发布':btn('确认发布','publish','','primary')))+
      '<div class="summary"><b>'+p.products.length+' 款</b><b>'+p.looks.length+' 套</b><b>本周新增 '+p.fresh.length+' 款</b></div>'+
      (p.offline?.length?'<p class="warn">下架 '+p.offline.length+' 款，隐藏 '+p.hiddenLooks+' 套搭配　'+escape(p.offline.join('、'))+'</p>':'')+
      '<p>未进入穿搭、将独立展示的款号　'+escape(p.singles.join('、')||'无')+'</p>'+
      (p.offline?.length?'<p>换季后请检查当前首页主图是否仍适用。</p>':'')+
      '<h2>首页主图</h2><div class="tiles">'+p.waves.filter(w=>w.id===p.current).map(w=>
        '<article class="tile">'+img(w.hero)+'<b>'+escape(w.season)+' · 第 '+escape(w.number)+' 波段</b></article>').join('')+'</div>'+
      (p.looks.length?'<h2>穿搭画册</h2>'+lookTiles(p.looks,false):'')+
      '<h2>在售商品</h2><div class="tiles preview-products">'+p.products.map(item=>
        '<article class="tile">'+img(item.images[0])+'<div class="line"><b>'+escape(item.sku+' '+item.name)+'</b><strong>¥'+
        (item.priceFen/100).toFixed(2)+'</strong></div><small>'+escape(item.variants.map(v=>v.color+' '+v.size).join('、'))+'</small></article>'
      ).join('')+'</div>'
  }else if(page==='客户管理'){
    await clients(0)
  }else if(page==='每周回访'){
    const {current:totals,trend}=await weeklyReport(call)
    const rate=(n,d)=>d?(100*n/d).toFixed(1)+'%':'无样本'
    const detail=[['本周访问',totals.visitors],['查看详情',totals.viewed],['新增收藏',totals.favorited],['选款',totals.selected],['从搭配选款',totals.styled],['同套选两款以上',totals.combined],['生成报单',totals.reported]]
    section.innerHTML=bar(brand+'　·　按北京时间周一开始，统计独立客户，排除测试邀请码。')+
      '<div class="summary"><b>上周客户回访 '+rate(totals.returned,totals.previous)+'</b> '+totals.returned+' / '+totals.previous+' 人</div>'+
      '<div class="summary"><b>同套多款选款 '+rate(totals.combined,totals.styled)+'</b> '+totals.combined+' / '+totals.styled+' 人</div>'+
      '<h2>近七周</h2><table id="weekly"><tr><th>周一日期</th><th>到访人数</th><th>上周客户回访率</th><th>同套多款选款率</th><th>报单人数</th></tr>'+
      trend.map(w=>'<tr><td>'+w.monday+(w.current?' · 本周进行中':'')+'</td><td>'+w.visitors+'</td><td>'+w.returned+'</td><td>'+w.combined+'</td><td>'+w.reported+'</td></tr>').join('')+
      '</table><p>回访率按上周到访客户计算，同套多款率按从搭配选款的客户计算。括号内为人数。</p>'+
      '<table><tr><th>本周行为</th><th>人数</th></tr>'+detail.map(([label,n])=>'<tr><td>'+label+'</td><td>'+n+'</td></tr>').join('')+'</table><p>同一客户在每行只计一次。选款与报单均为意向，实际拿货量以 ERP 为准。</p>'
  }else if(page==='数据同步'){
    const m=await call('stockStatus',{stockAlerts:true})
    stockAlerts(m.alerts)
    const unknown=m.products.filter(p=>p.pending).map(p=>'<li>'+escape(p.sku)+'　'+p.variants.filter(v=>v.available===null)
      .map(v=>escape(v.color+' '+v.size)).join('、')+'</li>').join('')
    section.innerHTML=bar('仅同步已发布款的可用现货和本周实际出货，不改变上下架和价格。',btn('导出对照表','mapping')+btn('核对快照','sync','','primary'))+
      '<p class="'+(m.pending?'warn':'')+'">'+escape(m.message)+'　·　'+m.pending+' / '+m.count+' 个规格待核</p>'+
      '<p>最近成功同步　'+(m.at?stamp(m.at):'暂无记录')+(m.failedAt?'　·　失败时间 '+stamp(m.failedAt):'')+'</p>'+
      (unknown?'<details><summary>查看待核款号、颜色和尺码</summary><ul>'+unknown+'</ul></details>':'')+'<br>'+
      '<table><tr><th>已发布款号</th><th>批发价</th><th>色码规格数</th></tr>'+m.products.map(p=>'<tr><td>'+escape(p.sku)+'</td><td>¥'+p.priceFen/100+'</td><td>'+p.variants.length+'</td></tr>').join('')+'</table>'
  }else if(page==='历史版本'){
    const rev=await call('revisions')
    section.innerHTML=bar('最近 20 次发布前的快照。恢复后须重新预览、发布。')+
      (rev.length?'<table>'+rev.map(r=>'<tr><td>'+stamp(r.archived)+'</td><td>'+r.count+' 款</td><td>'+btn('恢复到草稿','restore',r.id)+'</td></tr>').join('')+'</table>':empty('暂无历史版本'))
  }
}
async function clients(offset){
  const {rows,more}=await call('customers',{offset})
  section.innerHTML=bar('两个品牌共用客户准入。手机号在详情中查看。',btn('邀请码记录','invites','0')+btn('审核专用码','invite','review')+btn('内部测试码','invite','test')+btn('生成邀请码','invite','','primary'))+
    '<table><thead><tr><th>客户</th><th>类型</th><th>手机尾号</th><th>登记时间</th><th>状态</th><th></th></tr></thead><tbody>'+
    rows.map(c=>'<tr><td>'+escape(c.city+' · '+c.surname)+'</td><td>'+escape(c.kind)+'</td><td>'+escape(c.phone)+'</td><td>'+stamp(c.joined)+'</td><td>'+
      (c.active?'已准入':'已撤权')+'</td><td>'+btn('查看','customer',c.id)+'</td></tr>').join('')+'</tbody></table><div class="tools">'+
    (offset?btn('上一页','clients',offset-50):'')+(more?btn('下一页','clients',offset+50):'')+'</div>'
}
// Decode sequentially, before either upload route. Never enlarge or replace a smaller source.
async function mobilePhoto(file){
  if(!['image/jpeg','image/png','image/webp'].includes(file.type))return file
  const bitmap=await createImageBitmap(file)
  try{
    const scale=Math.min(1,2048/Math.max(bitmap.width,bitmap.height))
    if(scale===1&&file.size<350*1024)return file
    const canvas=document.createElement('canvas')
    canvas.width=Math.max(1,Math.round(bitmap.width*scale))
    canvas.height=Math.max(1,Math.round(bitmap.height*scale))
    canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height)
    const jpeg=file.type==='image/jpeg'
    const data=await new Promise(resolve=>canvas.toBlob(resolve,jpeg?'image/jpeg':'image/webp',0.9))
    if(!data||data.size>=file.size)return file
    const ext={'image/jpeg':'jpg','image/webp':'webp','image/png':'png'}[data.type]
    return new File([data],file.name.replace(/\.[^.]+$/,'')+'.'+ext,{type:data.type})
  }finally{bitmap.close()}
}
async function upload(form,previous=[],max=24){
  const selected=form.getAll('files').filter(f=>f.size)
  if(!selected.length){
    if(!previous.length)throw Error('请先上传图片')
    return previous
  }
  if(selected.length>max)throw Error('最多选择 '+max+' 张图片')
  const result=[]
  for(const file of selected)result.push(await gateway.upload(brand,await mobilePhoto(file)))
  return result
}
const waves=current=>'<label>所属波段<select name="wave" required>'+options(draft.waves.map(w=>[w.id,w.season+' · '+w.number]),current||draft.current)+'</select></label>'
function replace(list,key,item){
  const i=list.findIndex(x=>x[key]===item[key])
  if(i===-1)list.unshift(item)
  else list[i]=item
}
async function matchOriginals(indexFile,all,brand){
  if(indexFile.size>2000000)throw Error('索引文件过大')
  const index=JSON.parse(await indexFile.text())
  if(index.version!==1||!index.brands?.[brand])throw Error('请选择电脑录款索引')
  const {text,styles}=index.brands[brand]
  const codes=new Set()
  for(const group of ['WELOVER','APECTA'])for(const {sku} of index.brands[group].styles){
    const key=sku.slice(4).toUpperCase()
    if(!key||codes.has(key))throw Error('短款号缺失或跨品牌重复，请复核索引')
    codes.add(key)
  }
  const images=[]
  for(const {sku,images:expected} of styles){
    const short=sku.slice(4)
    const found=new Map()
    for(const f of all){
      const parts=f.webkitRelativePath.split('/')
      if(parts.length!==3||parts[1]!==short||!/^(模特图|细节图)_\d+\.(jpg|png)$/i.test(f.name))continue
      const digest=await crypto.subtle.digest('SHA-256',await f.arrayBuffer())
      const key=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
      found.set(key,f)
    }
    if(found.size!==expected.length||expected.some(k=>!found.has(k)))throw Error(short+' 原图缺失或已变化，请重新核对')
    expected.forEach((key,i)=>{
      const f=found.get(key)
      images.push(new File([f],sku+'@'+(i+1)+'.'+f.name.split('.').pop(),{type:f.type}))
    })
  }
  return {text,images}
}
function batch(){
  if(!draft.waves.length)return wave('')
  let folderFiles=null
  const uploaded=new Map()
  modal('批量录款 · '+brand,waves(draft.current)+
    '<label>直接用原图时，先选电脑录款索引<input id="skuIndex" type="file" accept=".json"></label>'+
    '<label>选择「款号素材」总目录，或已配好的 '+brand+' 文件夹<input id="skuFolder" type="file" webkitdirectory multiple></label>'+
    '<p id="folderStatus" role="status">包含各批次的录款.txt 和原图。检查后再确认上传。也可在下方手动录款。</p>'+
    '<p>从表格按下列顺序复制，一行一个颜色。多个尺码用逗号分隔，卖点可留空。</p>'+
    '<label>款号　品名　品类　批发价（元）　颜色　色值　尺码　卖点<textarea rows="6" name="rows" required placeholder="W201　短马甲　外套　169　乳白　#eeeae3　均码"></textarea></label>'+
    files('选择全部图片，文件名如 W201@1.jpg、W201@2.jpg')+
    '<div id="batchProgress" hidden><progress></progress> <span role="status"></span></div>'+
    '<small>仅新增款式。每款 1 至 24 张图，按序号升序排列，首图用于分类和报单。</small>',async form=>{
      const list=prepareBatch({text:form.get('rows'),files:folderFiles||form.getAll('files'),brand,wave:form.get('wave'),products:draft.products})
      const count=list.reduce((n,g)=>n+g.files.length,0)
      if(!confirm(brand+' 将新增 '+list.length+' 款，共 '+count+' 张图片，确认写入草稿？'))return
      const progress=dialog.querySelector('#batchProgress')
      const meter=progress.querySelector('progress'),label=progress.querySelector('span')
      const controls=[...dialog.querySelectorAll('input,textarea,select,button')].filter(c=>!c.disabled)
      for(const c of controls)c.disabled=true
      meter.max=count
      meter.value=0
      progress.hidden=false
      let current=''
      try{
        for(const group of list){
          for(const file of group.files){
            current=file.name
            label.textContent='正在核对 '+current+' · '+meter.value+' / '+count+' 张'
            const bytes=await crypto.subtle.digest('SHA-256',await file.arrayBuffer())
            const key=brand+'/'+Array.from(new Uint8Array(bytes)).join(',')
            if(!uploaded.has(key)){
              const id=await gateway.upload(brand,await mobilePhoto(file))
              if(!id)throw Error('上传结果未确认')
              uploaded.set(key,id)
            }
            group.product.images.push(uploaded.get(key))
            meter.value++
          }
        }
        label.textContent='图片已齐，正在保存草稿…'
        await save({...draft,products:[...list.map(g=>g.product),...draft.products]})
      }catch(error){
        if(dialog.open){
          label.textContent=meter.value<count?
            current+' 未完成，已确认 '+meter.value+' / '+count+' 张。本次未写入草稿，保留窗口即可重试。':
            '草稿保存结果未确认，请先刷新核对，避免重复录款。'
          submit.textContent=meter.value<count?'继续上传':'重新检查'
        }else if(draft.products.some(p=>p.sku===list[0].product.sku)){
          throw Error('草稿已保存，预览加载失败，请刷新查看')
        }
        throw error
      }finally{
        for(const c of controls)c.disabled=false
      }
    },'检查并导入')
  const picker=dialog.querySelector('#skuFolder'),status=dialog.querySelector('#folderStatus')
  const rows=dialog.querySelector('[name=rows]'),manual=dialog.querySelector('[name=files]')
  const submit=dialog.querySelector('.actions button')
  const indexInput=dialog.querySelector('#skuIndex')
  picker.onchange=async()=>{
    const all=Array.from(picker.files)
    if(!all.length)return
    indexInput.disabled=picker.disabled=submit.disabled=manual.disabled=rows.readOnly=true
    folderFiles=null
    dialog.querySelector('#batchProgress').hidden=true
    submit.textContent='检查并导入'
    rows.value=manual.value=''
    try{
      let text,images
      if(indexInput.files.length){
        status.textContent='正在本机核对 '+brand+' 原图，请稍候…'
        ;({text,images}=await matchOriginals(indexInput.files[0],all,brand))
      }else{
      if(all.some(f=>f.webkitRelativePath.split('/')[0]!==brand))throw Error('请选取名为 '+brand+' 的品牌文件夹')
      const sheets=all.filter(f=>f.name==='录款.txt').sort((a,b)=>a.webkitRelativePath.localeCompare(b.webkitRelativePath))
      if(!sheets.length)throw Error('未找到录款.txt，请选择已匹配 ERP 的目录')
      images=all.filter(f=>/\.(png|jpe?g|webp)$/i.test(f.name))
      const lines=[]
      for(const sheet of sheets){
        if(sheet.size>1024*1024)throw Error('录款表过大，请分批选择')
        lines.push(...(await sheet.text()).replace(/^\uFEFF/,'').split(/\r?\n/).filter(l=>!l.startsWith('款号\t')))
      }
      text=lines.join('\n')
      }
      const list=prepareBatch({text,files:images,brand,wave:draft.current,products:draft.products})
      rows.value=text
      folderFiles=images
      status.textContent=brand+' · '+list.length+' 款 · '+images.length+' 张图 · '+list.reduce((s,g)=>s+g.product.variants.length,0)+' 个规格，尚未上传'
      submit.disabled=false
    }catch(e){status.textContent=e.message+'。请重新选择，或关闭后手动录款。'}
    finally{picker.disabled=false;indexInput.disabled=!!folderFiles}
  }
}
function spec(v={}){
  return '<div class="spec" data-key="'+escape(v.id)+'"><input placeholder="颜色" required maxlength="20" value="'+escape(v.color)+'"><input type="color" value="'+escape(v.hex||'#dedbd5')+'"><input required placeholder="尺码" maxlength="20" value="'+escape(v.size||'均码')+'">'+
    '<select>'+options([['','跟随款式'],...policies],v.policy||'')+'</select>'+btn('×','deleteSpec')+'</div>'
}
function product(id){
  if(!draft.waves.length)return wave('')
  const p=draft.products.find(p=>p.sku===id)||{variants:[{}]}
  modal(id?'编辑商品':'新增商品','<div class="fields">'+field('款号','sku',id,'text',id?'readonly':'required pattern="[A-Za-z0-9][A-Za-z0-9_\\-]{0,39}"')+
    field('品名','name',p.name)+field('品类','category',p.category)+field('批发价（元）','price',p.priceFen?p.priceFen/100:'','number','required step="0.01" min="0.01"')+
    waves(p.wave)+'<label>缺货处理<select name="policy">'+options(policies,p.policy)+'</select></label></div>'+field('卖点','selling',p.selling,'text','maxlength="200"')+
    files(id?'替换整款图片（留空保留原图）':'商品原图，最多 24 张')+'<p>分别指定封面和齐色图，可用同一张。封面排在首位，齐色图优先展示。新上传照片会优化体积，请自行保留原文件。</p><div id="roles"></div><div class="line">颜色、色点、尺码、预订处理'+btn('增加规格','addSpec')+'</div><div id="specs">'+
    p.variants.map(spec).join('')+'</div>'+(id?btn('移除商品资料','removeProduct',id,'warn'):''),async form=>{
      const sku=form.get('sku').trim()
      if(!id&&draft.products.some(q=>q.sku===sku))throw Error('款号已存在')
      const variants=[...dialog.querySelectorAll('.spec')].map(el=>{
        const [color,hex,size,policy]=[...el.children].map(n=>n.value.trim())
        const old=p.variants.find(x=>x.id===el.dataset.key)
        return {id:old&&old.color===color&&old.size===size?old.id:uid(),color,hex,size,policy}
      })
      if(!variants.length||new Set(variants.map(v=>JSON.stringify([v.color,v.size]))).size!==variants.length)throw Error('请核对规格，不能重复或留空')
      const next=structuredClone(draft)
      const count=form.getAll('files').filter(f=>f.size).length||p.images?.length||0
      const [cover,color]=['cover','colorPhoto'].map(key=>form.has(key)?Number(form.get(key)):-1)
      if(![cover,color].every(n=>Number.isInteger(n)&&n>=0&&n<count))throw Error('请指定封面图和齐色图')
      const source=await upload(form,p.images)
      const order=[...new Set([cover,color,...source.keys()])]
      const images=order.map(n=>source[n])
      replace(next.products,'sku',{...p,sku,brand,variants,priceFen:Math.round(Number(form.get('price'))*100),images,colorIndex:order.indexOf(color),
        wave:form.get('wave'),policy:form.get('policy'),name:form.get('name'),selling:form.get('selling'),category:form.get('category')})
      await save(next)
    })
  const picker=dialog.querySelector('[name=files]'),roles=$('#roles')
  function showRoles(){
    const selected=Array.from(picker.files)
    const photos=selected.length?selected:p.images||[]
    const known=!selected.length&&Number.isInteger(p.colorIndex)
    roles.replaceChildren()
    if(photos.length>24){roles.textContent='每款最多 24 张，请重新选择';return}
    photos.forEach((photo,i)=>{
      const card=document.createElement('div')
      const radio=(name,title,checked)=>'<label><input type="radio" required name="'+name+'" value="'+i+'" '+(checked?'checked':'')+'>'+title+'</label>'
      card.innerHTML=(selected.length?'<canvas width="180" height="240"></canvas>':img(photo))+
        radio('cover','封面图',known&&i===0)+radio('colorPhoto','齐色图',known&&p.colorIndex===i)
      roles.append(card)
      if(selected.length){
        const canvas=card.querySelector('canvas')
        createImageBitmap(photo,{resizeWidth:180}).then(pic=>{
          const k=Math.min(180/pic.width,240/pic.height)
          canvas.getContext('2d').drawImage(pic,(180-pic.width*k)/2,(240-pic.height*k)/2,pic.width*k,pic.height*k)
          pic.close()
        }).catch(()=>{card.textContent='图片无法读取，请重新选择'})
      }
    })
  }
  picker.onchange=showRoles
  showRoles()
}
function wave(id){
  const w=draft.waves.find(w=>w.id===id)||{}
  modal(id?'编辑波段':'新增波段',field('季节（含年份）','season',w.season)+
    '<label>波段<select name="number">'+options([1,2,3].map(n=>[n,'第 '+n+' 波段']),w.number)+'</select></label>'+
    files('本周上新主图',false)+'<label><input type="checkbox" name="current" '+(!draft.current||id===draft.current?'checked':'')+'>设为当前波段</label>',async f=>{
    const next=structuredClone(draft),key=id||uid()
    if(f.has('current'))next.current=key
    replace(next.waves,'id',{id:key,season:f.get('season'),number:Number(f.get('number')),hero:(await upload(f,w.hero?[w.hero]:[],1))[0]})
    await save(next)
  })
}
function look(id){
  if(!draft.waves.length)return wave('')
  const l=draft.looks.find(l=>l.id===id)||{skus:[]}
  modal(id?'编辑穿搭':'新增穿搭',waves(l.wave)+files('主图及细节图（1 至 3 张，留空保留）。三张图按左侧主图、右上细节、右下细节排列。')+
    '<label><input type="checkbox" name="scene" '+(l.scene?'checked':'')+'>首页场景搭配</label>关联本品牌商品<div class="choice">'+draft.products.map(p=>
      '<label><input type="checkbox" name="skus" value="'+escape(p.sku)+'" '+(l.skus.includes(p.sku)?'checked':'')+'>'+img(p.images[0])+escape(p.sku)+'</label>').join('')+'</div>'+
    (id?btn('移除穿搭','removeLook',id,'warn'):''),async f=>{
      const next=structuredClone(draft)
      const skus=f.getAll('skus')
      if(!skus.length)throw Error('至少选择一款自售商品')
    replace(next.looks,'id',{id:id||uid(),wave:f.get('wave'),photos:await upload(f,l.photos,3),skus,scene:f.has('scene')})
      await save(next)
    })
}
function shelf(offline){
  const title=offline?'批量下架':'重新上架'
  const items=draft.products.filter(p=>!!p.offline!==offline)
  if(!items.length)return notify(offline?'没有可下架的商品':'没有可重新上架的商品')
  modal(title+' · '+brand,'<p>勾选要调整的商品。下架保留原图和规格，关联搭配在整套商品都上架时恢复。发布前请核对波段封面。</p>'+
    draft.waves.map(w=>{
      const group=items.filter(p=>p.wave===w.id)
      return group.length?'<h3>'+escape(w.season)+' · 第 '+escape(w.number)+' 波段</h3><div class="choice">'+group.map(p=>
        '<label><input name="skus" type="checkbox" value="'+escape(p.sku)+'">'+img(p.images[0])+escape(p.sku+' '+p.name)+'</label>').join('')+'</div>':''
    }).join(''),async form=>{
      const skus=form.getAll('skus')
      if(!skus.length)throw Error('请选择款号')
      if(!confirm(brand+' '+title+' '+skus.length+' 款？仅修改草稿，发布后生效。'))return
      await call('shelf',{skus,offline,version})
      dialog.close()
      await load()
      notify('已调整草稿，请到预览发布核对')
    },'更新草稿')
}
const actions={
  takeOff:()=>shelf(true),putBack:()=>shelf(false),
  mapping:async()=>{
    const m=await call('mapping')
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([JSON.stringify(m)],{type:'application/json'}))
    link.download=brand+'-mapping.json'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),2000)
  },
  sync:()=>modal('核对库存与出货快照','<label>选择转换后的文件<input name="snapshot" type="file" accept=".json" required></label>',async f=>{
    const {snapshot,review}=JSON.parse(await f.get('snapshot').text())
    if(!snapshot||snapshot.brand!==brand||!Array.isArray(snapshot.stock)||!snapshot.stock.length)throw Error('该文件不属于当前品牌，或库存明细为空')
    const m=await call('mapping')
    if(snapshot.revision!==m.revision)throw Error('商品对照已变更，请重新导出对照表并转换')
    const missing=m.products.reduce((n,p)=>n+p.variants.length,0)-snapshot.stock.length
    if(!Array.isArray(snapshot.unknown)||missing!==snapshot.unknown.length)throw Error('规格覆盖不完整，请重新核对')
    const note=brand+' · '+stamp(snapshot.at)+'\n'+snapshot.stock.length+' 个库存规格，'+missing+' 个规格待核\n'+
      (review?.priceDifferences?.length?'价格差异（不自动改价） '+review.priceDifferences.join('、')+'\n':'')+
      (gateway.demo?'仅更新本地示例。':'将更新客户可见库存及热销榜。')+'确认同步？'
    if(!confirm(note))return
    await call('stock',{snapshot});dialog.close();await render();notify('同步完成')
  },'检查数据'),
  product,look,wave,batch,clients:id=>clients(Number(id)),close:()=>dialog.close(),
  reload:load,nav:async id=>{page=id;await render()},
  brand:async id=>{const before=brand;brand=id;try{await load()}catch(e){brand=before;draft=null;login();throw e}},
  logout:async()=>{await gateway.logout();login()},
  addSpec:()=>$('#specs').insertAdjacentHTML('beforeend',spec()),
  deleteSpec:(_,el)=>el.parentElement.remove(),
  removeProduct:async id=>{
    if(draft.looks.some(l=>l.skus.includes(id)))throw Error('请先在穿搭画册中移除该商品关联')
    if(confirm('从草稿移除此款资料？若要保留图和色码，请取消并使用「批量下架」。'))await save({...draft,products:draft.products.filter(p=>p.sku!==id)})
  },
  removeLook:async id=>{if(confirm('从草稿移除此套？'))await save({...draft,looks:draft.looks.filter(l=>l.id!==id)})},
  invite:async id=>{
    const {code,test,expires}=await call('invite',{test:id==='test',review:id==='review'})
    modal(id==='review'?'审核专用码':test?'内部测试码':'一次性邀请码','<strong>'+escape(code)+'</strong><p>仅显示一次，有效至 '+stamp(expires)+'。</p><p>'+
      (id==='review'?'仅供微信审核，一码一个微信，不计入回访。审核后从邀请码记录进入审核账号撤权。':test?'仅用于体验客户页面，行为不计入回访数据。':'仅供一个微信用户使用，请单独发给客户。')+'</p>')
  },
  invites:async id=>{
    const offset=Number(id)
    const {rows,more}=await call('invites',{offset})
    modal('邀请码记录','<p>仅显示尾号。已使用的号码请从客户列表管理准入。</p>'+
      '<table><tr><th>类型和尾号</th><th>生成时间</th><th>到期时间</th><th>状态</th><th></th></tr>'+
      rows.map(r=>'<tr><td>'+(r.review?'审核':r.test?'测试':'客户')+' · '+escape(r.tail)+'</td><td>'+(r.created?stamp(r.created):'早期记录')+
        '</td><td>'+(r.expires?stamp(r.expires):'未设置')+'</td><td>'+escape(r.state)+'</td><td>'+
        (r.reviewCustomer?btn('审核账号','customer',r.reviewCustomer):r.state==='未使用'?btn('作废','cancelCode',r.id+'@'+offset,'warn'):'')+'</td></tr>').join('')+'</table>'+
      (offset?btn('上一页','invites',offset-50):'')+(more?btn('下一页','invites',offset+50):''))
  },
  cancelCode:async key=>{
    if(!confirm('作废这个尚未使用的邀请码？'))return
    const [id,offset]=key.split('@')
    await call('cancelInvite',{id})
    await actions.invites(offset)
  },
  contact:async(id,el)=>{
    const epoch=privacyEpoch
    const {phone}=await call('contact',{customer:id})
    if(epoch!==privacyEpoch||!dialog.open||document.hidden||!el.isConnected)return
    dialog.querySelector('[data-contact]').textContent=phone
    el.hidden=true
    clearTimeout(maskTimer)
    maskTimer=setTimeout(maskContact,30000)
  },
  customer:async id=>{
    const c=await call('customer',{customer:id})
    const list=rows=>rows.map(r=>escape((r.kind==='look'?'穿搭 ':'款号 ')+r.id)+' · '+stamp(r.at)).join('<br>')||'暂无'
    modal('客户详情','<b>'+escape(c.city+' '+c.surname+' · '+c.kind)+'</b><p><span data-contact="'+escape(c.phone)+'">'+escape(c.phone)+'</span> '+
      (c.active?btn('查看手机号','contact',id)+' <small>查看后 30 秒隐藏</small>':'')+'</p>'+
      c.activity.map(a=>'<h2>'+a.brand+'</h2><p>近期浏览</p><small>'+list(a.events)+'</small><p>收藏</p><small>'+list(a.likes)+'</small>').join('')+
      (c.canCorrect?btn('更正客户资料','correctCustomer',id):'')+
      (c.active?btn('撤销两个品牌的准入','revoke',id,'warn'):'已撤权'))
  },
  correctCustomer:async id=>{
    maskContact()
    const c=await call('customer',{customer:id})
    if(!c.canCorrect||document.hidden||!dialog.open)return
    const kinds=['实体店','二级批发商']
    modal('更正客户资料','<p>请先核实客户本人请求。两个品牌共用此资料。</p>'+
      field('姓氏','surname',c.surname,'text','required maxlength="15"')+
      field('城市','city',c.city,'text','required maxlength="60"')+
      '<label>客户类型<select name="kind">'+options(kinds.map(k=>[k,k]),c.kind)+'</select></label>'+
      field('新手机号（当前尾号 '+escape(c.phone.slice(-4))+'，不修改请留空）','newPhone','','tel',
        'autocomplete="off" maxlength="11" pattern="1[3-9][0-9]{9}"'),async form=>{
        const patch={},phone=form.get('newPhone').trim()
        for(const key of ['surname','city','kind'])if(form.get(key).trim()!==c[key])patch[key]=form.get(key).trim()
        if(phone)patch.phone=phone
        if(!Object.keys(patch).length)return notify('资料没有变化')
        if(!confirm('确认更正 '+c.city+' '+c.surname+'（'+c.phone+'）的资料？'+
          (phone?'新手机号尾号 '+phone.slice(-4)+'。':'')+'两个品牌同时生效。'))return
        maskContact()
        const result=await call('correctCustomer',{customer:id,version:c.profileVersion,patch,confirm:true})
        dialog.close()
        await clients(0)
        notify(result.changed?'已更正客户资料':'资料没有变化')
      },'确认更正')
  },
  revoke:async id=>{
    if(!confirm('确认撤销此客户对两个品牌的访问权限？'))return
    await call('revoke',{customer:id});dialog.close();await clients(0)
  },
  publish:async()=>{
    if(!confirm('确认发布 '+brand+' 第 '+version+' 版？'+(gateway.demo?'只影响本地示例。':'客户会看到新内容。')))return
    await call('publish',{version,confirm:true});await load();notify('已发布')
  },
  restore:async id=>{
    if(!confirm('将所选历史版本恢复为新草稿？当前未发布修改将被替换。'))return
    await call('restore',{version,id});await load();notify('已恢复至草稿')
  }
}
document.addEventListener('click',e=>{
  const el=e.target.closest('[data-action]')
  if(el)run(()=>actions[el.dataset.action](el.dataset.id,el))
})
if(gateway.demo||gateway.resume)run(start)
else login()
