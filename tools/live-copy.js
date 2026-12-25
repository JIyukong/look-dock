const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const dir=path.resolve(__dirname,'../erp/private/素材核对/20261225-140202/录款准备-xO9OEt/首发-U4joDJ')
module.exports=(brand,link)=>{
  const data={}
  for(const name of ['catalog','drafts','stock']){
    const value=require(path.join(dir,name+'-live.json'))[brand]
    data[name]=JSON.parse(JSON.stringify(value),(k,v)=>{
      if(typeof v!=='string'||!v.startsWith('cloud://'))return v
      const file=path.basename(v)
      assert.ok(v.endsWith('/sl2/'+brand+'/'+file)&&/^[a-f0-9]{32}\.(jpg|png)$/.test(file))
      const local=path.join(dir,brand,file)
      assert.ok(fs.existsSync(local))
      return link(file,local)
    })
  }
  return data
}
