// Canvas 2D 按已验收的报单版式绘制。原图必须先通过受控读取换成可用路径。
async function renderReport(canvas,report,page) {
  const rowsByImage=new Map()
  report.rows.forEach((row,i)=>{
    if(!rowsByImage.has(row.image))rowsByImage.set(row.image,[])
    rowsByImage.get(row.image).push(i)
  })
  async function imageFor(src) {
    const image=canvas.createImage()
    await new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(new Error('商品图片加载超时')),15000)
      image.onload=()=>{clearTimeout(timeout);resolve()}
      image.onerror=()=>{clearTimeout(timeout);reject(new Error('商品图片加载失败'))}
      image.src=src
    })
    return image
  }
  // Keep the text full size while reducing row padding for larger selections.
  const extra=page?.last?88:0
  const rowHeight=Math.max(76,Math.min(168,Math.floor((7800-306-extra)/report.rows.length)))
  const bottom=196+report.rows.length*rowHeight
  canvas.width=900
  canvas.height=bottom+110+extra
  const ctx=canvas.getContext('2d')
  function rect(x,y,w,h,color){ctx.fillStyle=color;ctx.fillRect(x,y,w,h)}
  function label(text,x,y,size,bold=false,color='#151515',align='center',maxWidth=165){
    ctx.font=(bold?'bold ':'')+size+'px sans-serif'
    ctx.fillStyle=color
    ctx.textAlign=align
    ctx.textBaseline='middle'
    ctx.fillText(String(text),x,y,maxWidth)
  }
  rect(0,0,900,canvas.height,'white')
  rect(0,0,900,118,'#101010')
  label(report.brand,41,62,48,true,'white','left',500)
  label('选款单',863,60,32,false,'white','right')
  if(page)label('第 '+page.number+' / '+page.count+' 页',534,60,28,false,'white','center',230)
  rect(0,118,900,78,'#f3f3f3')
  const columns=[100,301,495,666,808]
  ;['商品图片','款号','颜色','尺码','数量'].forEach((t,i)=>label(t,columns[i],158,27,false,'#555'))
  let total=0
  const styles=new Set()
  report.rows.forEach((row,j)=>{
    const top=196+j*rowHeight,mid=top+rowHeight/2
    total+=row.qty
    styles.add(row.sku)
    if(j)rect(42,top,816,2,'#eaeaea')
    label(row.sku,301,mid,34,true)
    ctx.beginPath()
    ctx.arc(451,mid,13,0,2*Math.PI)
    ctx.fillStyle=row.hex
    ctx.fill()
    ctx.strokeStyle='#ccc'
    ctx.stroke()
    label(row.color,523,mid,30,false,'#151515','center',108)
    label(row.size,666,mid,31,false,'#151515','center',120)
    label(row.qty,808,mid,40,true)
  })
  // Avoid retaining every full-resolution original while drawing the sheet.
  for(const [src,indices] of rowsByImage){
    const img=await imageFor(src)
    const ratio=Math.min(102/img.width,(rowHeight*136/168)/img.height)
    const w=img.width*ratio,h=img.height*ratio
    for(const j of indices)ctx.drawImage(img,100-w/2,196+(j+0.5)*rowHeight-h/2,w,h)
  }
  rect(42,bottom,816,3,'#171717')
  label(page?'本页小计':'合计',42,bottom+54,30,true,'#151515','left')
  label(styles.size+' 款',666,bottom+54,30)
  label(total+' 件',808,bottom+54,34,true)
  if(page?.last){
    label('整单合计',42,bottom+142,30,true,'#151515','left')
    label(page.styles+' 款',666,bottom+142,30)
    label(page.total+' 件',808,bottom+142,34,true)
  }
  return new Promise((resolve,reject)=>wx.canvasToTempFilePath({
    canvas,fileType:'png',destWidth:canvas.width,destHeight:canvas.height,
    success:result=>resolve(result.tempFilePath),fail:reject
  }))
}
renderReport.pages=async function(canvas,report,current=()=>true){
  const rows=report.rows
  if(rows.length<=98)return [await renderReport(canvas,report)]
  const count=Math.ceil(rows.length/97)
  const styles=new Set(rows.map(row=>row.sku)).size
  const total=rows.reduce((sum,row)=>sum+row.qty,0)
  const paths=[]
  for(let i=0;i<count;i++){
    if(!current())return []
    const slice=rows.slice(Math.floor(i*rows.length/count),Math.floor((i+1)*rows.length/count))
    paths.push(await renderReport(canvas,{brand:report.brand,rows:slice},
      {number:i+1,count,last:i+1===count,styles,total}))
  }
  return paths
}
module.exports=renderReport
