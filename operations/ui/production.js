import cloudbase from '@cloudbase/js-sdk'
const app=STALL_ENV?cloudbase.init({env:STALL_ENV}):null
const auth=app?.auth({persistence:'session'})
window.gateway={
  async login(username,password){
    if(!auth)throw new Error('尚未指定测试环境')
    const response=await auth.signInWithPassword({username,password})
    if(response.error)throw new Error('管理员登录失败，请检查账号')
  },
  async logout(){await auth?.signOut()},
  async call(data){
    const {result}=await app.callFunction({name:STALL_FUNCTION,data})
    if(!result.ok)throw Object.assign(new Error(result.message),{code:result.code})
    return result.data
  },
  async upload(brand,file){
    const ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[file.type]
    if(!ext)throw new Error('请选择 JPG、PNG 或 WebP 图片')
    const cloudPath=STALL_FOLDER+'/'+brand+'/'+crypto.randomUUID()+'.'+ext
    const {fileID}=await app.uploadFile({cloudPath,filePath:file})
    return fileID
  }
}
