const {publication,inventory}=require('../cloudfunctions/stallShowroom/domain')
const {inviteKey}=require('../cloudfunctions/stallShowroom/service')
const now=Date.parse('2026-12-21T10:00:00+08:00')
const form={action:'register',code:'ABCD12345678',surname:'陈',city:'杭州',phone:'13800000000',kind:'实体店',consent:true}
const brand='WELOVER'
function draft(b=brand) {
  const sku=b===brand?'25195':'A001'
  const variants=['米白','米灰','深咖'].flatMap((color,i)=>['S','M','L'].map(size=>({
    id:sku+'_'+i+size,color,size,hex:['#ede5d8','#ac9e90','#412f29'][i]
  })))
  const base={brand:b,wave:'autumn',category:'裤装',name:'直筒裤',priceFen:12800}
  return {brand:b,waves:[{id:'autumn',season:'秋冬',number:1,hero:'3.jpg'}],current:'autumn',
    products:[{...base,sku,variants,images:['1.jpg']},...['马甲','打底衫','阔腿裤'].map((name,i)=>({
      ...base,sku:b[0]+i,name,category:['外套','针织','裤装'][i],images:['0.jpg','3.jpg'],
      variants:[{id:b[0]+i,color:'白色',size:'均码',hex:'#ffffff'}]
    }))],looks:[{id:'look1',wave:'autumn',photos:['3.jpg','0.jpg'],scene:true,skus:[0,1,2].map(i=>b[0]+i)}]}
}
function memory({empty=false}={}) {
  let values=new Map(),queue=Promise.resolve()
  const store={
    put(table,key,value){values.set(table+':'+key,structuredClone(value))},
    get(table,key){return structuredClone(values.get(table+':'+key))},
    list(table,where,order,offset,limit,after){
      return [...values].filter(([k])=>k.startsWith(table+':')).map(([k,value])=>({id:k.split(':')[1],value}))
        .filter(row=>Object.entries(where).every(([key,v])=>key.split('.').reduce((obj,s)=>obj[s],row)===v))
        .filter(row=>!after||row.value[order]<after)
        .sort((a,b)=>a.value[order]===b.value[order]?0:a.value[order]<b.value[order]?1:-1).slice(offset,offset+limit)
    },
    transaction(fn){
      const result=queue.then(async()=>{
        const before=structuredClone(values)
        try {return await fn({get:store.get,put:store.put})}
        catch(e){values=before;throw e}
      })
      queue=result.catch(()=>{})
      return result
    }
  }
  if(empty)return store
  store.put('invites',inviteKey(form.code),{enabled:true})
  for (const b of [brand,'APECTA']) store.put('catalog',b,publication(b,draft(b),null,now))
  store.put('stock',brand,inventory(store.get('catalog',brand),{brand,at:now,
    stock:[{sku:'25195',id:'25195_1M',available:2,inTransit:20}],shipments:[{sku:'25195',count:8}]},null,now))
  return store
}
module.exports={now,form,brand,draft,memory}
