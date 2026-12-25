'use strict'
// Owner-authorized initial data only. Does not change maintenance, invite users or submit the app.
const assert=require('node:assert/strict'),path=require('node:path')
const {connect}=require('./wechat-cloud-test')
const {sync}=require('../operations/daily')
const base=path.resolve(__dirname,'../erp/private/素材核对/20261225-140202/录款准备-xO9OEt/首发-U4joDJ')
const brands=['WELOVER','APECTA']
async function main(){
  const mini=await connect()
  try{
    await new Promise(resolve=>setTimeout(resolve,2200))
    const check=async()=>{
      const ok=await mini.evaluate(async()=>{
        const call=async(name,action)=>(await wx.cloud.callFunction({name,data:{action}})).result
        const a=await call('stallOperations','session'),c=await call('stallShowroom','session')
        return a.ok&&a.data.roles.includes('edit')&&c.code==='MAINTENANCE'
      })
      assert.equal(ok,true,'owner or hold')
    }
    const call=async data=>{
      const r=await mini.evaluate(async payload=>(await wx.cloud.callFunction({name:'stallOperations',data:payload})).result,data)
      if(!r.ok)throw Error(data.action+' '+r.code+' '+r.message)
      return r.data
    }
    await check()
    for(const brand of brands){
      const draft=require(path.join(base,brand+'.json'))
      let current=await call({action:'draft',brand})
      if(current.version===0){
        assert.equal(current.draft.products.length,0)
        await call({action:'save',brand,version:0,draft})
        current=await call({action:'draft',brand})
      }
      assert.equal(current.version,1)
      assert.ok(require('node:util').isDeepStrictEqual(current.draft,draft),'draft mismatch')
      const preview=await call({action:'preview',brand,version:1})
      assert.equal(preview.products.length,draft.products.length)
      assert.equal(preview.looks.length,1)
      console.log(brand,'draft verified',preview.products.length)
    }
    if(process.argv[2]!=='--internal-catalog')return
    await check()
    for(const brand of brands){
      const current=await call({action:'draft',brand})
      if(!current.published)await call({action:'publish',brand,version:1,confirm:true})
      const m=await call({action:'mapping',brand})
      assert.equal(m.revision,require(path.join(base,brand+'-mapping.json')).revision)
      console.log(brand,'private catalog verified')
    }
    const result=await sync(async data=>{
      assert.ok(['checkBatch','batch','mapping'].includes(data.action))
      if(data.action==='batch')await check()
      return call(data)
    },'rds-verified',{apply:true})
    console.log(JSON.stringify(result.status))
  }finally{mini.disconnect()}
}
main().then(()=>process.exit(0),e=>{console.error(e.message.slice(0,140));process.exit(1)})
