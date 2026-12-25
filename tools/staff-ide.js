'use strict'
// Private subprocess of the integration test. Restrict requests to test functions and test PNGs.
const {connect}=require('./wechat-cloud-test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const fs=require('node:fs')
async function run(){
  const mini=await connect()
  try{
    await new Promise(r=>setTimeout(r,2400))
    const lines=require('node:readline').createInterface({input:process.stdin})
    for await(const line of lines){
      const {action,brand,...args}=JSON.parse(line)
      assert.ok(['WELOVER','APECTA'].includes(brand))
      let result
      if(action==='upload'){
        const file=fs.readFileSync(__dirname+'/../output/staging/'+brand+'.png','base64')
        assert.equal(file,args.data)
        result=await mini.evaluate(async(brand,file,uuid)=>{
          const local=wx.env.USER_DATA_PATH+'/'+uuid+'.png'
          const fs=wx.getFileSystemManager()
          fs.writeFileSync(local,file,'base64')
          try{
            const r=await wx.cloud.uploadFile({cloudPath:'sl2test/'+brand+'/'+uuid+'.png',filePath:local})
            return {ok:true,data:r.fileID}
          }catch(e){return {ok:false,code:e.errCode,message:'upload error'}}
          finally{fs.unlinkSync(local)}
        },brand,file,randomUUID())
      }else{
        result=await mini.evaluate(async(data)=>{
          try{return (await wx.cloud.callFunction({name:'sl2TestOperations',data})).result}
          catch(e){return {ok:false,code:e.errCode,message:'call error'}}
        },{action,brand,...args})
      }
      console.log(JSON.stringify(result))
    }
  }finally{mini.disconnect()}
}
setTimeout(()=>process.exit(3),180000)
run().then(()=>process.exit(0),e=>{console.error(e.name);process.exit(1)})
