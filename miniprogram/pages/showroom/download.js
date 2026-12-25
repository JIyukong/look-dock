function use(method,options={}) {
  return new Promise((resolve,reject)=>wx[method]({...options,success:resolve,fail:reject}))
}
async function album(current=()=>true){
  if(!current())return false
  if(typeof wx.getPrivacySetting==='function'){
    try{
      const {needAuthorization}=await use('getPrivacySetting')
      if(!current())return false
      if(needAuthorization)await use('requirePrivacyAuthorize')
    }catch{return false}
  }
  if(!current())return false
  const scope='scope.writePhotosAlbum'
  const {authSetting}=await use('getSetting')
  if(!current())return false
  if(authSetting[scope])return true
  if(authSetting[scope]===undefined){
    try{await use('authorize',{scope});return true}catch{}
  }
  if(!current())return false
  const answer=await use('showModal',{title:'需要相册权限',content:'允许保存后才能把所选图片存入相册。',confirmText:'去设置'})
  if(!current()||!answer.confirm)return false
  return !!(await use('openSetting')).authSetting[scope]
}
async function saveOriginals(urls,progress,current=()=>true){
  const unique=[...new Set(urls)]
  if(!await album(current)) return {denied:true,failed:unique}
  const failed=[]
  for(let i=0;i<unique.length;i++){
    if(!current())return {cancelled:true}
    progress(i+1,unique.length)
    try{
      const file=await use('downloadFile',{url:unique[i]})
      if(!current())return {cancelled:true}
      if(file.statusCode!==200)throw new Error('下载失败')
      await use('saveImageToPhotosAlbum',{filePath:file.tempFilePath})
    }catch{failed.push(unique[i])}
  }
  return {denied:false,failed}
}
module.exports={album,saveOriginals}
