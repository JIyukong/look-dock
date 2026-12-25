'use strict'
// Prepare a local recovery copy only. No cloud connection or live access changes.
const assert=require('node:assert/strict')
const tables='customers invites catalog stock selections visits history reports staff audit drafts revisions'.split(' ')
function recoveryCopy(source,now=Date.now()){
  assert.ok(Number.isSafeInteger(now)&&now>0,'恢复时间无效')
  assert.deepEqual(Object.keys(source).sort(),[...tables].sort(),'备份集合清单不匹配')
  const db=structuredClone(source)
  // The destination's live maintenance switch must never be overwritten by a backup.
  if(Array.isArray(db.staff))db.staff=db.staff.filter(r=>r?._id!=='maintenance')
  if(Array.isArray(db.drafts))db.drafts=db.drafts.filter(r=>!['trial-WELOVER','trial-APECTA'].includes(r?._id))
  for(const table of tables){
    const ids=new Set()
    assert.ok(Array.isArray(db[table]),'备份集合格式异常')
    for(const row of db[table]){
      assert.ok(row&&typeof row._id==='string'&&row._id&&!ids.has(row._id),'记录缺少编号或重复')
      ids.add(row._id)
      const value=row.value
      assert.ok(value&&typeof value==='object'&&!Array.isArray(value),'记录内容异常')
      if(table==='staff')row.value={active:false,expires:0}
      if(table==='customers')value.active=false
      if(table==='invites')value.enabled=false
      if(table==='stock'){
        assert.ok((value.at??0)<=now&&(value.failedAt??0)<=now,'库存时间晚于恢复时间')
        Object.assign(value,{failed:true,failedAt:now,recoveryAt:now,reason:'RECOVERY'})
      }
    }
  }
  return db
}
// Only transform an offline isolated export. A real target must be verified independently.
function relocateTestCopy(source,from,to,files,now=Date.now()){
  for(const prefix of [from,to]){
    assert.match(prefix,/^cloud:\/\/[a-z0-9-]+\.[a-z0-9-]+\/sl2test\/$/)
  }
  assert.notEqual(from,to,'目标与源环境相同')
  const db=recoveryCopy(source,now)
  const used=new Set()
  let references=0
  function image(brand,id){
    assert.ok(['WELOVER','APECTA'].includes(brand)&&typeof id==='string'&&id.startsWith(from+brand+'/'),'图片不属于原环境或当前品牌')
    const path=id.slice(from.length)
    assert.match(path,/^(WELOVER|APECTA)\/(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.png$/)
    assert.ok(files.has('sl2test/'+path),'备份缺少原图')
    references++
    used.add(path)
    return to+path
  }
  function collection(data,brand){
    assert.equal(data.brand,brand,'目录品牌不符')
    for(const wave of data.waves)wave.hero=image(brand,wave.hero)
    for(const p of data.products){
      assert.equal(p.brand,brand,'商品品牌不符')
      p.images=p.images.map(id=>image(brand,id))
    }
    for(const look of data.looks)look.photos=look.photos.map(id=>image(brand,id))
  }
  for(const row of db.catalog)collection(row.value,row._id)
  for(const row of db.drafts)collection(row.value.draft,row._id)
  for(const row of db.revisions)collection(row.value.catalog,row.value.catalog.brand)
  for(const {value} of db.selections)
    for(const line of value.cart)line.image=image(value.brand,line.image)
  for(const {value:{data}} of db.reports)
    for(const line of data.rows)line.image=image(data.brand,line.image)
  // Do not silently leave a new media field pointing at the original environment.
  assert.ok(!JSON.stringify(db).includes(from),'仍有未处理的源环境地址')
  return {db,references,originals:used.size}
}
module.exports={recoveryCopy,relocateTestCopy}
