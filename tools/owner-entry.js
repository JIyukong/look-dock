'use strict'
// Local preview only. Keep the release untouched and change just the initial page.
const path=require('node:path')
const fs=require('node:fs')
const assert=require('node:assert/strict')
const {verify}=require('./candidate')
const name=process.argv[2]
assert.match(name,/^rc-[a-zA-Z0-9_-]{6}$/)
const base=path.resolve(__dirname,'../output')
const source=path.join(base,'candidates',name)
verify(source)
const preview=path.join(base,'device-preview')
fs.mkdirSync(preview,{recursive:true})
const out=fs.mkdtempSync(path.join(preview,'management-'))
const config=JSON.parse(fs.readFileSync(path.join(source,'project.config.json')))
delete config.cloudfunctionRoot
config.projectname='StallLook 店主管理预览'
fs.writeFileSync(path.join(out,'project.config.json'),JSON.stringify(config,null,2))
fs.cpSync(path.join(source,'miniprogram'),path.join(out,'miniprogram'),{recursive:true})
const appFile=path.join(out,'miniprogram/app.json')
const app=JSON.parse(fs.readFileSync(appFile))
assert.deepEqual(app.pages,['pages/showroom/index','pages/staff/index'])
app.pages.reverse()
fs.writeFileSync(appFile,JSON.stringify(app,null,2))
for(const f of Object.keys(require(path.join(source,'manifest.json')).sha256)){
  if(f.startsWith('miniprogram/')&&f!=='miniprogram/app.json')
    assert.ok(fs.readFileSync(path.join(source,f)).equals(fs.readFileSync(path.join(out,f))))
}
console.log(path.basename(out))
