'use strict'
const {status}=require('../operations/sync')
function inspect(data,now){
  const alerts=[]
  for(const name of ['sl2TestShowroom','sl2TestOperations']){
    const {state,rows}=data[name]
    if(state!=='Active')alerts.push(name+' 未就绪，检查部署状态')
    const calls=new Map()
    for(const [id,start,http,ret] of rows){
      if(start&&String(http)==='202'&&String(ret)==='2')continue
      calls.set(id,calls.get(id)||String(http)!=='200'||String(ret)!=='0')
    }
    if(!calls.size)alerts.push(name+' 近一天没有调用结果可核查，需人工试用')
    const errors=[...calls.values()].filter(Boolean).length
    if(errors)alerts.push(name+' 抽查 '+calls.size+' 次调用，有 '+errors+' 次异常，请查云函数日志')
  }
  for(const brand of ['WELOVER','APECTA']){
    const catalog=data.catalog[brand],stock=data.stock[brand]
    if(catalog?.brand!==brand||!catalog.products.length){
      alerts.push(brand+' 在售目录缺失或品牌不符')
      continue
    }
    const result=status(catalog,stock,now)
    if(result.state!=='ready'||result.pending)alerts.push(brand+' '+result.message+'，待核 '+result.pending+' 个色码')
  }
  if(data.stock.WELOVER?.at!==data.stock.APECTA?.at)alerts.push('两个品牌的库存时间不一致，请核对同步批次')
  return alerts
}
module.exports=inspect
if(require.main===module){
  try{
    const alerts=inspect(JSON.parse(require('node:fs').readFileSync(0,'utf8')),Date.now())
    console.log(alerts.length?alerts.join('\n'):'隔离环境抽查通过，云函数与库存未发现异常')
    process.exitCode=alerts.length?1:0
  }catch{
    console.error('巡检输入不完整，请重新核查')
    process.exitCode=2
  }
}
