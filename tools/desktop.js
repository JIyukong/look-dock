'use strict'
const ticket=location.hash.slice(1)||sessionStorage.getItem('desktopTicket')||''
const pageId=crypto.randomUUID()
sessionStorage.setItem('desktopTicket',ticket)
history.replaceState(null,'','/')
async function post(path,body){
  const response=await fetch('/'+path,{method:'POST',headers:{'X-Stall-Desktop':ticket,'X-Stall-Page':pageId},body,keepalive:path==='leave'})
  if(!response.ok)throw Object.assign(Error('本机连接失效，请重新打开工作台'),{code:'LOGIN'})
  const r=await response.json()
  if(!r.ok)throw Object.assign(Error(r.message),{code:r.code})
  return r.data
}
function heartbeat(){
  post('alive','').then(active=>{
    if(!active&&sessionStorage.getItem('paired')==='yes'){
      sessionStorage.removeItem('paired')
      location.reload()
    }
  }).catch(()=>{})
}
window.addEventListener('pagehide',()=>{post('leave','').catch(()=>{})})
window.addEventListener('pageshow',heartbeat)
setInterval(heartbeat,30000)
window.gateway={
  resume:sessionStorage.getItem('paired')==='yes',
  pair:()=>post('pair',''),
  async call(data){
    const result=await post('call',JSON.stringify(data))
    if(data.action==='session')sessionStorage.setItem('paired','yes')
    return result
  },
  async logout(){
    sessionStorage.removeItem('paired')
    return post('call',JSON.stringify({action:'closeDesktop'}))
  },
  upload:(brand,file)=>{
    if(file.size>16*1024*1024)throw Error('单张图片超过 16 MB，请检查 '+file.name)
    return post('upload/'+brand,file)
  }
}
