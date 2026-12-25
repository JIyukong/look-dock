'use strict'
// Negative checks touch a new temporary copy only.
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const {verify}=require('./candidate')
const name=process.argv[2]
assert.match(name,/^rc-[0-9a-zA-Z_-]{6}$/)
const dir=path.join(__dirname,'../output/candidates',name)
console.log(verify(dir))
const vars=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'))).variables
for(const fn of ['stallOperations','stallShowroom']){
  const file=path.join(dir,'cloudfunctions',fn,'index.js')
  assert.equal(spawnSync(process.execPath,['--check',file]).status,0)
  for(const mismatch of [{STALL_NAMESPACE:'sl2test_'},{STALL_MEDIA_PREFIX:'cloud://other.env/sl2/'},{STALL_APPID:'wrong'}]){
    const result=spawnSync(process.execPath,[file],{env:{...vars,...mismatch},encoding:'utf8'})
    assert.notEqual(result.status,0)
    assert.match(result.stderr,/Error: Wrong deployment target/)
  }
}
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'stalllook-build-test-'))
try{
  fs.cpSync(dir,temp,{recursive:true})
  const extra=path.join(temp,'sample.json')
  fs.writeFileSync(extra,'{}',{flag:'wx'})
  assert.throws(()=>verify(temp),/额外文件/)
  fs.unlinkSync(extra)
  fs.appendFileSync(path.join(temp,'miniprogram/app.js'),'void 0')
  assert.throws(()=>verify(temp),/文件已改变/)
  console.log('unexpected files, byte drift and six wrong runtime targets rejected')
}finally{
  if(path.dirname(temp)===os.tmpdir()&&/^stalllook-build-test-[a-zA-Z0-9_-]{6}$/.test(path.basename(temp))){
    fs.rmSync(temp,{recursive:true,force:false})
  }
}
verify(dir)
require('node:child_process').execFileSync(process.execPath,[path.join(__dirname,'check-runtime.js'),name],{stdio:'inherit'})
