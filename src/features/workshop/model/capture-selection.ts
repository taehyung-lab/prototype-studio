// 격리된 시연 안에서 생성한다. 외부 페이지나 사용자의 브라우저 화면에는 접근하지 않는다.
export const captureSelection = `
function maskedCopy(source){
 const copy=source.cloneNode(true)
 for(const el of [copy,...copy.querySelectorAll('[data-mask],input,textarea')]){
  if(el.dataset.mask)el.textContent=el.dataset.mask
  if(el.matches('textarea'))el.textContent=''
  if(el.matches('input,textarea')){
   if(el.type==='checkbox'||el.type==='radio')el.toggleAttribute('checked',el.checked)
   else {el.value='';el.removeAttribute('value')}
  }
 }
 return copy
}
function describeElement(el){
 const css=getComputedStyle(el)
 const copy=maskedCopy(el)
 const keys=['display','position','font-size','color','background-color','margin','padding','gap','width','height']
 return {id:el.id,tag:el.localName,label:el.getAttribute('aria-label')||el.closest('[data-area]')?.dataset.area||copy.textContent.trim().slice(0,80),html:copy.outerHTML,style:Object.fromEntries(keys.map(k=>[k,css.getPropertyValue(k)]))}
}
async function captureSelection(pos,hit){
 const rect=coordinates(pos)
 const region=!!(rect.w||rect.h)
 const elements=region?[...document.querySelectorAll('main [id]')].filter(el=>{
 const r=el.getBoundingClientRect()
 return r.left+scrollX<rect.x+rect.w&&r.right+scrollX>rect.x&&r.top+scrollY<rect.y+rect.h&&r.bottom+scrollY>rect.y
 }):hit?[hit]:[]
 const context={elements:elements.map(describeElement)}
 try{
 const viewportWidth=document.documentElement.clientWidth, viewportHeight=innerHeight
 const width=Math.max(1,Math.round(region?rect.w:Math.min(360,viewportWidth)))
 const height=Math.max(1,Math.round(region?rect.h:Math.min(160,viewportHeight)))
 const x=clamp(Math.round(region?rect.x:rect.x-width/2),viewportWidth-width)
 const y=clamp(Math.round(region?rect.y:rect.y-height/2),document.body.offsetHeight-height)
 if(width*height>4000000) return context
 const copy=maskedCopy(document.body)
 copy.removeAttribute('data-pick')
 copy.querySelectorAll('script,.pin,.region,dialog').forEach(el=>el.remove())
 copy.querySelectorAll('.focus').forEach(el=>el.classList.remove('focus'))
 copy.prepend(document.querySelector('style').cloneNode(true))
 const html=new XMLSerializer().serializeToString(copy)
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="'+x+' '+y+' '+width+' '+height+'"><foreignObject width="'+viewportWidth+'" height="'+document.body.offsetHeight+'">'+html+'</foreignObject></svg>'
 const img=new Image()
 img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
 await img.decode()
 const canvas=document.createElement('canvas')
 canvas.width=width
 canvas.height=height
 canvas.getContext('2d').drawImage(img,0,0)
 context.capture={png:canvas.toDataURL('image/png'),x,y,width,height,viewportWidth,viewportHeight}
 }catch{ /* 이미지 생성이 차단되어도 위치와 요소는 남긴다. */ }
 return context
}
`;
