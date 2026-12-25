'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const inspect=require('../tools/health')
test('巡检区分调用异常、无记录、过期与缺码，输出不含款号和日志',()=>{
  const now=Date.now(),data={catalog:{},stock:{}}
  for(const brand of ['WELOVER','APECTA']){
    data.catalog[brand]={brand,products:[{sku:'private',variants:[{id:'id'}]}]}
    data.stock[brand]={at:now,available:{id:0}}
  }
  data.sl2TestOperations={state:'Active',rows:[[0,true,'202','2'],[0,false,'200','0']]}
  data.sl2TestShowroom={state:'Active',rows:[[0,false,200,0]]}
  assert.deepEqual(inspect(data,now),[])
  data.sl2TestOperations.rows=[[0,true,202,2]]
  data.sl2TestShowroom={state:'Failed',rows:[[0,false,200,1],[0,false,200,0],[1,false,500,'private']]}
  data.stock.WELOVER.at-=48*3600000+1
  data.stock.APECTA.available={}
  const alerts=inspect(data,now).join(' ')
  for(const text of ['没有调用','未就绪','2 次异常','库存已过期','部分色码','时间不一致'])assert.ok(alerts.includes(text))
  assert.ok(!alerts.includes('private'))
})
