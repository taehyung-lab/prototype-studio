import { captureSelection } from './capture-selection';
// 시연 iframe 안에서 실행하는 연결 코드. 바깥 화면(Studio 또는 내려받은 합의 시연본)이 postMessage로 조작한다.
// 'view'는 요구사항 위치 보기만, 'annotate'는 보기와 의견 핀·위치 지정까지 한다. 'none'은 시연만 담는다.
export type Bridge = 'none' | 'view' | 'annotate';

// 요구사항 보기: 처음 볼 때 화면 표시와 스크롤을 기억했다가 보기를 끝내면 그대로 되돌린다.
// 의견 핀을 함께 쓰면 redraw가 핀을 다시 그린다.
const viewBridge = `
let inspect=false
addEventListener('message',e=>{if(e.source===parent&&typeof e.data?.inspect==='boolean')inspect=e.data.inspect})
document.addEventListener('click',e=>{
 if(!inspect)return
 const el=e.target.closest('[data-area]')
 e.preventDefault();e.stopImmediatePropagation()
 const around=[]
 for(let at=el;at;at=at.parentElement?.closest('[data-area]'))around.push(at.dataset.area)
 parent.postMessage({traceArea:el?.dataset.area??'',traceAreas:around},'*')
},true)
const viewSheet=document.createElement('style')
viewSheet.textContent='.viewing{outline:3px solid #a95735!important;outline-offset:-3px;box-shadow:inset 0 0 0 999px #a9573522!important}'
document.head.append(viewSheet)
let redraw=()=>{}
let before=null
const anchor=name=>[...document.querySelectorAll('[data-area]')].find(el=>el.dataset.area===name)||document.body
function view(area){
 document.querySelectorAll('.viewing').forEach(el=>el.classList.remove('viewing'))
 if(area===null){
  if(before){document.querySelectorAll('[data-screen]').forEach((s,i)=>s.hidden=before.hidden[i]);scrollTo(0,before.y);before=null}
  redraw();return
 }
 if(!before)before={hidden:[...document.querySelectorAll('[data-screen]')].map(s=>s.hidden),y:scrollY}
 const el=anchor(area)
 if(el===document.body){redraw();return}
 const section=el.closest('[data-screen]')
 if(section)document.querySelectorAll('[data-screen]').forEach(s=>s.hidden=s!==section)
 el.classList.add('viewing')
 el.scrollIntoView({block:'center'})
 redraw()
}
addEventListener('message',e=>{if(e.source===parent&&e.data&&'view' in e.data)view(e.data.view)})
// 지금 보이는 화면과 그 안의 위치를 바깥에 알려 해당 화면의 근거만 보여 주게 한다.
let told
function tellScreen(){
 const now=document.querySelector('[data-screen]:not([hidden])')
 if(now&&now===told)return
 told=now
 const areas=[...document.querySelectorAll('[data-area]')].filter(el=>{const own=el.closest('[data-screen]');return !own||own===now}).map(el=>el.dataset.area)
 const title=(now||document).querySelector('h1,h2,h3')?.textContent||document.title
 parent.postMessage({screen:{title,areas}},'*')
}
new MutationObserver(tellScreen).observe(document.querySelector('main')||document.body,{subtree:true,attributeFilter:['hidden']})
addEventListener('message',e=>{if(e.source===parent&&e.data?.where){told=undefined;tellScreen()}})
`;
// 다운로드 파일에는 의견 핀 코드와 댓글을 넣지 않는다.
const annotationBridge =
  viewBridge +
  `
const sheet=document.createElement('style')
sheet.textContent='body{min-height:100vh}body[data-pick]{touch-action:none;user-select:none}body[data-pick] *{cursor:crosshair}.pin{position:absolute;z-index:6;width:28px;height:28px;border:2px solid white;border-radius:50%;padding:0;background:#a95735;color:#fff;box-shadow:0 1px 5px #0004;font:bold 13px sans-serif;cursor:pointer}.pin.active{outline:3px solid #a95735;outline-offset:2px}.region{pointer-events:none;position:absolute;z-index:5;border:2px solid #a95735;background:#a9573518}.region.active{background:#a9573535}.pin.pending{pointer-events:none}.pin.mark{background:#174399}.region.mark{border-color:#174399;background:#17439918}'
document.head.append(sheet)
let state={pins:[]}, start=null, suppress=false
redraw=()=>draw()
const send=data=>parent.postMessage(data,'*')
const clamp=(val,limit)=>Math.max(0,Math.min(val,limit))
function coordinates(position){
 const rect=anchor(position.anchor).getBoundingClientRect()
 return {x:rect.left+scrollX+position.x*rect.width,y:rect.top+scrollY+position.y*rect.height,w:position.w*rect.width,h:position.h*rect.height}
}
${captureSelection}
// marker.kind가 'mark'면 수정 요청의 화면 표시(①②…), 아니면 의견 핀이다.
function paint(marker){
 if(marker.position.screen && marker.position.screen!==document.querySelector('[data-screen]:not([hidden])')?.dataset.screen)return
 const {x,y,w,h}=coordinates(marker.position)
 const active=(marker.id===state.active?' active':'')+(marker.kind==='mark'?' mark':'')
 if(w||h){
 const rect=document.createElement('div')
 rect.dataset.region=''
 rect.className='region'+active
 Object.assign(rect.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'})
 document.body.append(rect)
 }
 const pin=document.createElement('button')
 pin.className='pin'+active+(marker.id?'':' pending')
 pin.type='button'
 pin.style.left=clamp(x-14,document.documentElement.clientWidth-30)+'px'
 pin.style.top=clamp(y-14,document.body.offsetHeight-30)+'px'
 pin.textContent=marker.number
 pin.setAttribute('aria-label',marker.label||'의견 '+marker.number)
 pin.onclick=()=>send({thread:marker.id})
 document.body.append(pin)
 if(marker.id&&marker.id===state.reveal)pin.scrollIntoView({block:'nearest'})
}
function draw(){
 document.querySelectorAll('.pin,.region').forEach(el=>el.remove())
 state.pins.forEach(paint)
 state.reveal=null
}
addEventListener('message',e=>{
 if(e.source!==parent)return
 if(!Array.isArray(e.data?.pins))return
 const next=e.data
 const screen=next.pins.find(p=>p.id&&p.id===next.reveal)?.position.screen
 const requested=screen||(next.area!==state.area&&anchor(next.area).closest('[data-screen]')?.dataset.screen)
 if(requested)document.querySelectorAll('[data-screen]').forEach(el=>el.hidden=el.dataset.screen!==requested)
 state=next
 if(!state.pick)start=null
 document.body.toggleAttribute('data-pick',state.pick)
 document.querySelectorAll('[data-area]').forEach(el=>el.classList.toggle('focus',el.dataset.area===state.area))
 draw()
})
new ResizeObserver(draw).observe(document.body)
addEventListener('resize',draw)
function position(e){
 const region=Math.hypot(e.clientX-start.x,e.clientY-start.y)>6
 const local=anchor(start.area).getBoundingClientRect()
 const within=e.clientX>=local.left&&e.clientX<=local.right&&e.clientY>=local.top&&e.clientY<=local.bottom
 const name=within?start.area:''
 const rect=anchor(name).getBoundingClientRect()
 const x=clamp(start.x-rect.left,rect.width),y=clamp(start.y-rect.top,rect.height)
 const x2=region?clamp(e.clientX-rect.left,rect.width):x
 const y2=region?clamp(e.clientY-rect.top,rect.height):y
 return {screen:document.querySelector('[data-screen]:not([hidden])')?.dataset.screen,anchor:name,x:Math.min(x,x2)/rect.width,y:Math.min(y,y2)/rect.height,w:Math.abs(x-x2)/rect.width,h:Math.abs(y-y2)/rect.height}
}
document.addEventListener('pointerdown',e=>{
 suppress=false
 if(!state.pick||!e.isPrimary||e.button!==0)return
 e.preventDefault()
 const hit=e.target.closest('main [id]')||e.target.closest('[data-control]')?.querySelector('[id]')
 start={hit,x:e.clientX,y:e.clientY,area:hit?.dataset.area||e.target.closest('[data-area]')?.dataset.area||''}
 document.body.setPointerCapture(e.pointerId)
},true)
document.addEventListener('pointermove',e=>{
 if(!start||!e.isPrimary)return
 draw()
 paint({position:position(e),number:state.next,kind:state.nextKind})
})
document.addEventListener('pointercancel',()=>{start=null;draw()})
document.addEventListener('pointerup',e=>{
 if(!start||!e.isPrimary)return
 const pos=position(e),hit=start.hit
 start=null
 suppress=true
 const area=pos.anchor||(pos.w||pos.h?'선택 영역':'선택 위치')
 captureSelection(pos,hit).then(context=>send({position:pos,area,context}))
},true)
document.addEventListener('click',e=>{
 if(state.pick||suppress){e.preventDefault();e.stopPropagation();suppress=false}
},true)
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape')return
 // 시연 안에 포커스가 있어도 Esc가 의견 위치 지정이나 요구사항 보기를 끝내게 부모에 알린다.
 if(state.pick){e.preventDefault();send({cancel:true})}
 else send({escape:true})
},true)
`;
export const bridgeScript = (bridge: Bridge) =>
  bridge === 'annotate' ? annotationBridge : bridge === 'view' ? viewBridge : '';
