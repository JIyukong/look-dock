'use strict'
// Local-only simulator. Never part of the production bundle.
const http=require('node:http')
const fs=require('node:fs')
const path=require('node:path')
const {memory,form,draft}=require('../tests/fixture')
const {handle}=require('../cloudfunctions/stallShowroom/service')
const {staffRequest}=require('./actions')
const {randomUUID}=require('node:crypto')
const store=memory()
const uid='preview'
store.put('staff','admin',{uid:uid,active:true})
for(const brand of ['WELOVER','APECTA']){
  const d=draft(brand)
  d.products[1].images=['3.jpg','0.jpg']
  d.products[3].images=['2.jpg']
  d.looks.push({id:'look2',wave:'autumn',photos:['2.jpg'],scene:false,skus:d.looks[0].skus.slice(1)})
  if(brand==='APECTA'){
    d.products[0].images=['2.jpg']
    d.waves[0].hero='2.jpg'
  }
  store.put('drafts',brand,{version:1,draft:d})
}
const uploads=new Map()
const staticFiles={'/':'index.html','/app.js':'app.js','/style.css':'style.css','/transport.js':'demo-transport.js','/import.js':'../../miniprogram/pages/staff/import.js','/weekly.js':'../../miniprogram/pages/staff/weekly.js'}
const port=Number(process.env.STALL_DEMO_PORT||4178)
const host='127.0.0.1:'+port
const server=http.createServer(async(req,res)=>{
  const send=(value,type='application/json')=>{
    res.setHeader('Content-Type',type)
    res.end(type==='application/json'?JSON.stringify(value):value)
  }
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
  if(req.headers.host!==host){res.writeHead(403);return res.end()}
  try{
    if(req.method==='GET'){
      if(Object.hasOwn(staticFiles,req.url)){
        const file=staticFiles[req.url]
        return send(fs.readFileSync(path.join(__dirname,'ui',file)),{'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript'}[path.extname(file)])
      }
      if(/^\/[0-3]\.jpg$/.test(req.url))return send(fs.readFileSync(path.join(__dirname,'../交互原型/assets',req.url.slice(1))),'image/jpeg')
      if(uploads.has(req.url)){
        const [data,type]=uploads.get(req.url)
        return send(typeof data==='string'?fs.readFileSync(data):data,type)
      }
    }
    if(req.method!=='POST'||req.headers.origin!=='http://'+host||req.headers['x-local']!=='1'){
      res.writeHead(403);return res.end()
    }
    const chunks=[]
    let total=0
    for await(const chunk of req){
      total+=chunk.length
      if(total>12000000)throw Error('单个文件请小于 12 MB')
      chunks.push(chunk)
    }
    if(req.url==='/upload'){
      const type=req.headers['content-type']
      if(!['image/jpeg','image/png','image/webp'].includes(type)||uploads.size>=100)throw Error('不支持该文件或本地预览已满')
      const id='/asset-'+randomUUID()
      uploads.set(id,[Buffer.concat(chunks),type])
      return send({data:id})
    }
    const event=JSON.parse(Buffer.concat(chunks).toString())
    return send({data:await staffRequest(store,uid,event)})
  }catch(err){return send({message:err.message,code:err.code})}
})
async function run(){
  if(process.argv.includes('--live-copy')){
    for(const brand of ['WELOVER','APECTA']){
      const data=require('../tools/live-copy')(brand,(key,file)=>{
        uploads.set('/'+key,[file,key.endsWith('.jpg')?'image/jpeg':'image/png'])
        return '/'+key
      })
      for(const [table,value] of Object.entries(data))store.put(table,brand,value)
    }
    return server.listen(port,'127.0.0.1',()=>console.log('本机预览 http://'+host))
  }
  await handle(store,'demo-customer',form)
  await handle(store,'demo-customer',{brand:'WELOVER',action:'view',kind:'item',id:'25195'})
  await handle(store,'demo-customer',{brand:'WELOVER',action:'favorite',kind:'look',id:'look1',on:true})
  server.listen(port,'127.0.0.1',()=>console.log('本机预览 http://'+host))
}
run()
