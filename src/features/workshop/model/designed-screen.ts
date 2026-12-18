import type { Design } from './ai-schema';
import { annotationBridge } from './annotation-bridge';

// AI 값은 문자열과 제한된 속성으로만 사용한다. 실행 코드는 내려받은 파일과 시연이 공유한다.
export function designedHtml(design: Design, interactive: boolean) {
  const screens = JSON.stringify(design.screens).replaceAll('<', '\\u003c');
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; ${interactive ? 'img-src data:;' : ''} form-action 'none'; base-uri 'none'"><title>시연</title>
<style>
*{box-sizing:border-box}body{--accent:${design.accent};font:16px/1.6 system-ui,sans-serif;background:#f5f6f9;color:#182233;margin:0;padding:clamp(14px,4vw,48px);overflow-wrap:anywhere}
main{max-width:720px;margin:auto}small{color:#536078}h1{font-size:26px;margin:8px 0 24px}form{padding:clamp(16px,4vw,32px);background:white;border-radius:14px;border:1px solid #e1e5ed}form>*{display:block;margin:0 0 16px;white-space:pre-line}form>:last-child{margin-bottom:0}input,button,select{font:inherit;accent-color:var(--accent)}input:not([type=checkbox]),select{display:block;width:100%;border:1px solid #bbc4d3;padding:10px;border-radius:6px;margin-top:6px;background:white}input[type=checkbox]{width:18px;height:18px;vertical-align:middle;margin-right:12px}label:has(input[type=checkbox]){padding:12px 0;border-bottom:1px solid #eee;cursor:pointer}output{background:#f3f5fa;font-weight:700;padding:14px;border-radius:8px}form button{background:var(--accent);color:white;width:100%;border:none;border-radius:8px;padding:12px;font-weight:650;cursor:pointer}form button:hover{filter:brightness(.9)}.focus,[data-pick] [data-area]:hover{outline:2px solid #002fa7;outline-offset:4px}
</style><main><small>시연용 가상 데이터 · 실제 처리 없음</small></main>
<script>
(()=>{
const screens=${screens},main=document.querySelector('main'),values=new Map(),outputs=[]
function add(parent,tag,text=''){
const node=document.createElement(tag)
node.textContent=text
parent.append(node)
return node
}
function show(index){
main.querySelectorAll('section').forEach((el,i)=>el.hidden=i!==index)
scrollTo(0,0)
dispatchEvent(new Event('resize'))
}
function render(){
const checked=[...main.querySelectorAll('input:checked')]
const total=checked.reduce((sum,i)=>sum+(Number(i.value)||0),0)
for(const [el,template] of outputs)el.textContent=template.replace(/{{([a-zA-Z0-9_-]+)}}/g,(_,id)=>id==='total'?total.toLocaleString('ko-KR'):id==='count'?String(checked.length):values.get(id)?.value||'')
}
screens.forEach((screen,index)=>{
const section=add(main,'section')
section.dataset.screen=String(index+1)
section.hidden=index!==0
add(section,'h1',screen.title).id='heading-'+index
const form=add(section,'form')
form.onsubmit=e=>e.preventDefault()
form.oninput=render
for(const {type,id,label,value,required} of screen.items){
let el
if(type==='button'){
el=add(form,'button',label)
el.type='button'
el.onclick=()=>{if(!required||form.reportValidity())show(Number(value)-1)}
}else if(type==='note'||type==='output'){
el=add(form,type==='note'?'p':'output')
if(/{{(?!total}}|count}})/.test(label))el.dataset.mask=label.replace(/{{[^}]+}}/g,'•••')
outputs.push([el,label])
}else{
const wrapper=add(form,'label',label)
el=add(wrapper,type==='select'?'select':'input')
if(type==='select'){
for(const option of value.split('|'))add(el,'option',option)
}else{
el.type=type==='check'?'checkbox':type
if(type==='check'){wrapper.prepend(el);el.value=value}
else el.placeholder=value
}
el.required=required
values.set(id,el)
}
el.id='ai-'+id
el.dataset.area=id+' · '+label
if(el.parentElement.tagName==='LABEL')el.parentElement.dataset.control=el.dataset.area
}
})
render()
})()
;${interactive ? annotationBridge : ''}
</script></html>`;
}
