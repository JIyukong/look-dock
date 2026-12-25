'use strict'
const {connect}=require('./wechat-cloud-test')
const code=require('node:fs').readFileSync(0,'utf8').trim()
async function run(){
  if(!/^\d{8}$/.test(code))throw Error()
  const mini=await connect()
  try{
    await new Promise(resolve=>setTimeout(resolve,2000))
    const approved=await mini.evaluate(async value=>{
      const r=await wx.cloud.callFunction({name:'sl2TestOperations',data:{action:'approveDesktop',code:value}})
      return r.result.ok
    },code)
    if(!approved)throw Error()
  }finally{mini.disconnect()}
}
run().then(()=>process.exit(0),()=>process.exit(1))
