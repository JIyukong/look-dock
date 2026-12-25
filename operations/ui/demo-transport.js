async function post(path,body){
  const response=await fetch(path,{method:'POST',headers:{'X-Local':'1'},body})
  const result=await response.json()
  if(result.message)throw Object.assign(Error(result.message),{code:result.code})
  return result.data
}
window.gateway={demo:true,login:async()=>{},logout:async()=>{},call:data=>post('/call',JSON.stringify(data)),upload:(brand,file)=>post('/upload',file)}
