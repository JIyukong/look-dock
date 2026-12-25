'use strict'
// Read-only source material. Produce a local preview separate from the selected import index.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url')
const {createHash}=require('node:crypto')
const root=path.resolve(__dirname,'../erp/private/素材核对/20261223-184516')
const selected=JSON.parse(fs.readFileSync(path.join(root,'录款准备-4gjoLT/电脑录款索引.json')))
const files=short=>{
  const dir=path.join('D:/款号素材',short)
  return fs.readdirSync(dir).filter(n=>/^(模特图|细节图)_\d+\.(jpg|png)$/i.test(n)).sort().map(n=>path.join(dir,n))
}
const hashes=short=>files(short).map(f=>createHash('sha256').update(fs.readFileSync(f)).digest('hex'))
const old=selected.brands.APECTA.styles.find(p=>p.sku==='264G289013')
const w=new Set(selected.brands.WELOVER.styles.flatMap(p=>p.images))
const retained=selected.brands.APECTA.styles.filter(p=>p!==old)
const proposed=hashes('25130')
assert.equal(old.images.filter(x=>w.has(x)).length,5)
assert.equal(new Set(proposed).size,10)
assert.equal([...retained.flatMap(p=>p.images),...proposed].filter(h=>w.has(h)).length,0)
const card=(short,brand,name,note)=>`<article><small>${brand}　/　${short}</small><h2>${name}</h2>
<div>${files(short).map((file,i)=>{const url=pathToFileURL(file).href
return `<a href="${url}" target="_blank" rel="noopener"><img loading="lazy" alt="${short} 图 ${i+1}" src="${url}"></a>`}).join('')}</div><p>${note}</p></article>`
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>双品牌首发选款核对</title>
<style>body{margin:0;background:#f7f6f3;color:#191b18;font:16px/1.7 "Microsoft YaHei",sans-serif}main{max-width:1380px;margin:auto;padding:4vw}header{border-bottom:1px solid #c5c4bf;margin-bottom:28px}small{letter-spacing:2px}h1,h2{line-height:1.35}h1{font-size:clamp(26px,3vw,48px);margin:.45em 0}h2{font-size:20px;margin:8px 0 18px}p{color:#52554f}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(310px,100%),1fr));gap:24px}article{min-width:0}div{display:flex;gap:6px;overflow-x:auto;scroll-snap-type:x mandatory}a{flex:0 0 90%;scroll-snap-align:start}img{display:block;width:100%;aspect-ratio:3/4;object-fit:contain;background:#edece7}footer{padding:18px;background:#e6ebe4}</style>
<main><header><small>STALLLOOK　/　内部核对　　2026.12.24</small><h1>双品牌首发选款核对</h1><p>建议保留半裙，将开衫换成短款鹅绒服，两个品牌各有独立的模特图。每列横滑查看原图，点击可放大。</p></header>
<section>${card('15109','WELOVER','保留 · 毛圈工装直筒裙','与中间开衫共用 5 张模特图。保留原有图片顺序。')}
${card('289013','APECTA','暂缓 · 三粒扣拉毛羊绒开衫','模特图与半裙相同。可留待补拍后再上架。')}
${card('25130','APECTA','备选 · 小立领花苞短版鹅绒服','10 张原图与 WELOVER 首发图无重复。深咖、灰杏，均码。')}</section>
<footer>替换后仍为 WELOVER 32 款、APECTA 10 款。原有两套关联搭配不变。库存最近更新于 05:04，现已过期，上架前须复核。此页只供对比，未改商品或上传照片。</footer></main></html>`
fs.writeFileSync(path.join(root,'双品牌首发选款核对.html'),html)
console.log('42 styles, 405 image positions, 0 shared across brands after proposed replacement')
