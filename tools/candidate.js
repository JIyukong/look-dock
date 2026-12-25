'use strict'
// Local packaging only. New empty target every time, no upload or production writes.
const path=require('node:path')
const fs=require('node:fs')
const {execFileSync}=require('node:child_process')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const root=path.resolve(__dirname,'..')
const base=path.join(root,'output/candidates')
const ui=['index.html','app.js','import.js','weekly.js','transport.js','style.css'].map(f=>'web/'+f)
const backend=['index.js','package.json','package-lock.json']
const client=['app.json','app.js','environment.js',
  'pages/staff/pack.js',
  ...Array.from({length:5},(_,i)=>['icons/'+i+'.svg','icons/'+i+'-on.svg']).flat(),
  ...['showroom','staff'].flatMap(page=>['js','json','wxml','wxss'].map(ext=>'pages/'+page+'/index.'+ext)),
  'pages/showroom/report.js','pages/showroom/download.js','pages/staff/model.js','pages/staff/import.js','pages/staff/weekly.js']
const files=['project.config.json',...client.map(f=>'miniprogram/'+f),...ui,
  ...backend.map(f=>'cloudfunctions/stallOperations/'+f),
  ...[...backend,'activity.js','service.js','domain.js','media.js'].map(f=>'cloudfunctions/stallShowroom/'+f)].sort()
const read=(dir,name)=>fs.readFileSync(path.join(dir,name),'utf8')
const hash=buf=>createHash('sha256').update(buf).digest('hex')
function tree(dir,prefix=''){
  return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{
    assert.ok(!e.isSymbolicLink(),'链接不允许进入候选包')
    if(e.isDirectory())return tree(path.join(dir,e.name),prefix+e.name+'/')
    assert.ok(e.isFile())
    return [prefix+e.name]
  })
}
function verify(dir){
  const manifest=JSON.parse(read(dir,'manifest.json'))
  assert.deepEqual(tree(dir).sort(),[...files,'manifest.json'].sort(),'候选目录有文件缺失或额外文件')
  assert.equal(manifest.phase,'local-only')
  const {env,bucket,variables}=manifest
  assert.ok(/^[a-z][a-z0-9-]+$/.test(env)&&/^[a-z0-9-]+$/.test(bucket)&&bucket.includes(env))
  const config=JSON.parse(read(dir,'project.config.json'))
  assert.equal(config.appid,require('../project.config.json').appid)
  assert.equal(config.setting.urlCheck,true)
  assert.equal(config.miniprogramRoot,'miniprogram/')
  assert.equal(config.cloudfunctionRoot,'cloudfunctions/')
  assert.deepEqual(variables,{STALL_APPID:config.appid,STALL_NAMESPACE:'sl2_',STALL_MEDIA_PREFIX:'cloud://'+env+'.'+bucket+'/sl2/'})
  assert.deepEqual(JSON.parse(read(dir,'miniprogram/app.json')).pages,['pages/showroom/index','pages/staff/index'])
  assert.equal(read(dir,'miniprogram/environment.js'),'module.exports='+JSON.stringify(env))
  for(const file of files){
    const source=read(dir,file)
    assert.equal(hash(Buffer.from(source)),manifest.sha256[file],file+' 文件已改变')
    if(file.endsWith('.json'))JSON.parse(source)
    if(!file.endsWith('package-lock.json')){
      assert.ok(!/13800000000|测试城市|testProfile\s*:|ABCD12345678|ownerPreview|owner-preview/.test(source),'混入模拟客户资料 '+file)
      assert.ok(!/sl2Test(?:Showroom|Operations)|STALL_IDE_TEST|staff-ide|__auth\/env|private_key|BEGIN (?:RSA )?PRIVATE KEY/.test(source),'出现测试环境或密钥标记 '+file)
      if(!file.endsWith('transport.js'))assert.ok(!/127\.0\.0\.1:41\d+|tools\/wechat-test|tests\/fixture/.test(source),'测试路径 '+file)
    }
  }
  for(const [page,fn] of [['showroom','stallShowroom'],['staff','stallOperations']]){
    assert.ok(read(dir,'miniprogram/pages/'+page+'/index.js').includes("name:'"+fn+"'"))
    const entry=read(dir,'cloudfunctions/'+fn+'/index.js')
    assert.ok(entry.includes('STALL_NAMESPACE')&&entry.includes('STALL_MEDIA_PREFIX')&&entry.includes('STALL_APPID'))
    assert.ok(entry.startsWith("'use strict'\nif(process.env.STALL_NAMESPACE!=='sl2_'"),'未限制正式集合前缀')
  }
  const transport=read(dir,'web/transport.js')
  assert.ok(transport.includes(env)&&transport.includes('stallOperations'))
  return {name:path.basename(dir),files:files.length,bytes:files.reduce((n,f)=>n+fs.statSync(path.join(dir,f)).size,0),
    clientBytes:client.reduce((n,f)=>n+fs.statSync(path.join(dir,'miniprogram',f)).size,0)}
}
function build(env,bucket){
  assert.ok(/^[a-z][a-z0-9-]+$/.test(env)&&/^[a-z0-9-]+$/.test(bucket)&&bucket.includes(env),'请指定已核对的环境和存储桶')
  fs.mkdirSync(base,{recursive:true})
  const dir=fs.mkdtempSync(path.join(base,'rc-'))
  const config={...require('../project.config.json'),projectname:'StallLook'}
  const variables={STALL_APPID:config.appid,STALL_NAMESPACE:'sl2_',STALL_MEDIA_PREFIX:'cloud://'+env+'.'+bucket+'/sl2/'}
  const write=(file,data)=>{
    fs.mkdirSync(path.dirname(path.join(dir,file)),{recursive:true})
    fs.writeFileSync(path.join(dir,file),data,{flag:'wx'})
  }
  write('project.config.json',JSON.stringify(config,null,2))
  for(const f of client)write('miniprogram/'+f,f==='environment.js'?'module.exports='+JSON.stringify(env):read(root,'miniprogram/'+f))
  for(const f of files.filter(x=>x.startsWith('cloudfunctions/stallShowroom/')))write(f,read(root,f))
  execFileSync(process.execPath,['operations/build.js','--candidate'],{cwd:root,env:{...process.env,STALL_WEB_ENV:env,STALL_CANDIDATE:path.basename(dir)}})
  for(const fn of ['stallShowroom','stallOperations']){
    const file='cloudfunctions/'+fn+'/index.js'
    const guard="'use strict'\nif(process.env.STALL_NAMESPACE!=='sl2_'||process.env.STALL_APPID!=="+JSON.stringify(config.appid)+
      "||process.env.STALL_MEDIA_PREFIX!=="+JSON.stringify(variables.STALL_MEDIA_PREFIX)+")throw Error('Wrong deployment target')\n"
    fs.writeFileSync(path.join(dir,file),guard+read(dir,file))
  }
  const sha256=Object.fromEntries(files.map(name=>[name,hash(fs.readFileSync(path.join(dir,name)))]))
  write('manifest.json',JSON.stringify({phase:'local-only',env,bucket,variables,sha256},null,2))
  return verify(dir)
}
if(require.main===module){
  const [argument,second]=process.argv.slice(2)
  if(argument==='--verify'){
    assert.match(second,/^rc-[0-9a-zA-Z_-]{6}$/)
    console.log(verify(path.join(base,second)))
  }else console.log(build(argument,second))
}
module.exports={build,verify}
