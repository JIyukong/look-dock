const fs=require('node:fs')
const path=require('node:path')
process.chdir(__dirname)
const esbuild=require('esbuild')
const stage=process.argv.includes('--stage')
const candidate=process.argv.includes('--candidate')&&process.env.STALL_CANDIDATE
if(candidate&&!/^rc-[0-9a-zA-Z_-]{6}$/.test(candidate))throw Error('无效构建编号')
const dest=stage?'../output/staging':candidate?'../output/candidates/'+candidate:'dist'
const fn=dest+'/cloudfunctions/'+(stage?'sl2TestOperations':'stallOperations')
const out=dest+'/web'
fs.mkdirSync(fn,{recursive:true})
fs.mkdirSync(out,{recursive:true})
esbuild.buildSync({entryPoints:['entry.js'],outfile:fn+'/index.js',bundle:true,platform:'node',
  define:{STALL_PC_RELEASE:JSON.stringify(candidate||'')},
  minifySyntax:true,
  target:'node18',external:['wx-server-sdk','@cloudbase/node-sdk']})
const meta={name:'stall-operations-cloud',version:'0.1.0',private:true,main:'index.js',
  dependencies:{'wx-server-sdk':'4.0.3','@cloudbase/node-sdk':'3.19.1'}}
fs.writeFileSync(fn+'/package.json',JSON.stringify(meta,null,2))
const lock=JSON.parse(fs.readFileSync('../cloudfunctions/stallShowroom/package-lock.json'))
Object.assign(lock,{name:meta.name,version:meta.version})
lock.packages['']=meta
fs.writeFileSync(fn+'/package-lock.json',JSON.stringify(lock,null,2))
esbuild.buildSync({entryPoints:['ui/production.js'],outfile:out+'/transport.js',platform:'browser',bundle:true,
  minify:true,target:'es2020',define:{STALL_ENV:JSON.stringify(process.env.STALL_WEB_ENV||''),
    STALL_FUNCTION:JSON.stringify(stage?'sl2TestOperations':'stallOperations'),
    STALL_FOLDER:JSON.stringify(stage?'sl2test':'sl2')}})
for(const file of ['index.html','style.css','app.js'])fs.copyFileSync(path.join('ui',file),path.join(out,file))
for(const file of ['import.js','weekly.js'])fs.copyFileSync('../miniprogram/pages/staff/'+file,path.join(out,file))
console.log('后台构建完成',process.env.STALL_WEB_ENV?'指定环境':'未绑定环境')
