import type { Demo } from './demo';

/** 문서 안에 넣는 값. '<'를 바꿔 스크립트가 중간에 끝나지 않게 한다. */
const json = (value: unknown) =>
  JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
const inScript = (code: string) =>
  code.replace(/<\/(script)/gi, '<\\/$1').replaceAll('<!--', '<\\!--');
/** 외부와 통신하지 못하고, 문서 안에 적힌 코드와 그림만 쓴다. */
const policy =
  "default-src 'none';style-src 'unsafe-inline';script-src 'unsafe-inline';img-src data:;form-action 'none'";
const csp = `<meta http-equiv="Content-Security-Policy" content="${policy}">`;

/**
 * AI가 쓴 화면 코드만 도는 안쪽 문서. 공통 자료에 없는 표와 열, 없는 화면과 규칙을 쓰면 problems에 남긴다.
 * 바깥 문서와는 화면 이름만 주고받는다.
 */
export function stageHtml(demo: Demo) {
  const runtime = `(()=>{
const $=s=>document.querySelector(s),screens={},tables=${json(demo.base.tables)},problems=window.problems=[];
let now='',ctx={};
const say=m=>{m=now+': '+m;if(!problems.includes(m))problems.push(m)};
const plain=k=>typeof k!=='string'||k in Object.prototype||k==='toJSON'||k==='then';
const rows={};
for(const t of tables){
  const names=t.columns.map(c=>c.name),check=(how,c)=>{if(!plain(c)&&!names.includes(c))say('공통 자료에 없는 열을 '+how+' '+t.name+'.'+c)};
  const row=o=>new Proxy(o,{get:(o,c)=>{check('읽음',c);return o[c]},set:(o,c,v)=>{check('씀',c);o[c]=v;return true}});
  rows[t.name]=new Proxy(t.rows.map(r=>row(Object.fromEntries(names.map((c,i)=>[c,r[i]??''])))),{set(list,k,v){if(v&&typeof v==='object'&&k!=='length'){for(const c in v)check('씀',c);v=row(v)}list[k]=v;return true}});
}
const named=(o,what)=>new Proxy(o,{get:(o,k)=>{if(!plain(k)&&!(k in o))say(what+' '+k);return o[k]}});
const db=named(rows,'공통 자료에 없는 표');
const rules={};
function draw(){const el=document.createElement('div');$('#stage').replaceChildren(el);try{screens[now](el,ctx)}catch(e){say('그리지 못함 '+e.message);el.textContent='이 화면을 그리지 못했습니다.'}}
const closeModal=()=>{const m=$('#modal');m.hidden=true;m.replaceChildren()};
window.Demo={db,context:{},rules:named(rules,'공통 규칙에 없는 이름'),
  esc:v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),
  screen(id,f){screens[id]=f},
  rule(name,f){rules[name]=(...a)=>f(db,...a)},
  nextId(name){const list=db[name],first=String(list[0]?.id??name+'0'),[,head,tail]=first.match(/^(.*?)(\\d*)$/);let n=list.length;const id=()=>head+String(n).padStart(tail.length,'0');do n++;while(list.some(r=>r.id===id()));return id()},
  go(id,c={}){if(!screens[id]){say('없는 화면으로 이동 '+id);Demo.toast('아직 만들지 못한 화면입니다.');return}now=id;ctx=c;closeModal();draw();scrollTo(0,0);parent.postMessage({screen:id},'*')},
  redraw:()=>draw(),
  toast(m){const t=$('#toast');t.textContent=m;t.hidden=false;clearTimeout(t.timer);t.timer=setTimeout(()=>{t.hidden=true},2500)},
  modal(html,f){const m=$('#modal'),b=document.createElement('div');b.className='mbox';b.setAttribute('role','dialog');b.innerHTML=html;m.replaceChildren(b);m.hidden=false;m.onclick=e=>{if(e.target===m)closeModal()};f?.(b,closeModal)}};
window.made=()=>Object.keys(screens);
addEventListener('error',e=>say(e.message));
addEventListener('unhandledrejection',e=>say(String(e.reason?.message??e.reason)));
addEventListener('message',e=>{if(e.source===parent&&typeof e.data?.go==='string')Demo.go(e.data.go)});
})();`;
  const rules = demo.base.rules.map(
    (r) => `<script>Demo.rule(${json(r.name)},${inScript(r.code)}\n)</script>`
  );
  const parts = Object.values(demo.scripts).map((s) => `<script>{${inScript(s)}\n}</script>`);
  return `<!doctype html><html lang="ko"><meta charset="utf-8">${csp}<style>*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;padding:16px;background:#eceff3;font:14px/1.6 system-ui,'Apple SD Gothic Neo','Malgun Gothic',sans-serif}#modal{position:fixed;inset:0;background:#0006;display:grid;place-items:center;z-index:9}.mbox{background:#fff;padding:20px;border-radius:8px;max-width:min(1000px,92vw);max-height:88vh;overflow:auto}#toast{position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#18212c;color:#fff;padding:10px 16px;border-radius:6px;z-index:10}</style><style>${demo.base.css.replace(/<\/(style)/gi, '<\\/$1')}</style><main id="stage"></main><div id="modal" hidden></div><div id="toast" role="status" hidden></div><script>${inScript(runtime)}</script>${rules.join('')}${parts.join('')}<script>parent.postMessage({ready:true},'*')</script></html>`;
}

/**
 * 내려받아 그대로 열 수 있는 시연 한 파일. 왼쪽 메뉴, 가운데 시연, 오른쪽 정리본이다.
 * 정리본과 시안은 바깥 문서가 글자로만 그리고, AI 코드는 권한 없는 틀 안에서만 돈다.
 * pictures는 시안 번호 → 그림(data URL)이다. 비우면 시안 없이 만든다.
 */
export function demoHtml({
  title,
  label,
  demo,
  products,
  pictures = {},
}: {
  title: string;
  label: string;
  demo: Demo;
  /** 묶음 번호 → 자료 이름. */
  products: Record<string, string>;
  pictures?: Record<string, string[]>;
}) {
  const data = {
    label,
    screens: demo.screens,
    notes: demo.notes,
    products,
    pictures,
    ready: Object.keys(demo.scripts),
  };
  const shell = `(()=>{
const $=s=>document.querySelector(s),D=${json(data)},frame=$('#demo'),nav=$('#nav'),box=$('#notes');let now='';
const make=(tag,text,cls)=>{const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e};
let product='',menu='';
for(const unit of new Set(D.screens.map(s=>s.unit)))for(const s of D.screens.filter(s=>s.unit===unit)){
  if(D.products[unit]!==product){product=D.products[unit];menu='';nav.append(make('h2',product))}
  if(s.menu!==menu){menu=s.menu;nav.append(make('b',menu))}
  const b=make('button',s.title+(D.ready.includes(unit)?'':' · 만드는 중'));b.dataset.id=s.id;b.onclick=()=>open(s);nav.append(b);
}
const statuses=['합의','방향만 합의','미확정'];
function show(id){
  const s=D.screens.find(s=>s.id===id);if(!s)return;now=id;
  for(const b of nav.querySelectorAll('button'))b.setAttribute('aria-current',String(b.dataset.id===id));
  const notes=D.notes.filter(n=>n.screens.includes(id));
  box.replaceChildren(make('h2','이 화면의 정리 '+notes.length+'건'));
  if(!notes.length)box.append(make('p','이 화면에 이어진 질문이나 설명이 원본에 없습니다.'));
  for(const n of notes){const c=make('article','','card');c.append(make('span',n.status,'st s'+statuses.indexOf(n.status)),make('small',' '+n.shown),make('p',n.text));
    if(n.reason)c.append(make('p',n.reason,'why'));
    if(n.proposal)c.append(make('p',n.proposal.round+'차 자료의 다른 내용: '+n.proposal.text,'why'));
    c.append(make('small','근거 '+n.refs.join(', ')));box.append(c)}
  const pictures=s.from.flatMap(i=>D.pictures[i]??[]);
  if(pictures.length)box.append(make('h2','원래 시안'));
  for(const src of pictures){const i=make('img');i.src=src;i.alt='원래 시안';box.append(i)}
  box.scrollTop=0;parent!==window&&parent.postMessage({screen:id},'*');
}
function open(s){const ready=D.ready.includes(s.unit);frame.hidden=!ready;$('#wait').hidden=ready;if(ready)frame.contentWindow.postMessage({go:s.id},'*');else show(s.id)}
addEventListener('message',e=>{if(e.source!==frame.contentWindow)return;
  if(e.data?.ready===true)open(D.screens.find(s=>D.ready.includes(s.unit))??D.screens[0]);
  else if(typeof e.data?.screen==='string')show(e.data.screen)});
for(const [button,name] of [['#fold-nav','no-nav'],['#fold-notes','no-notes']])$(button).onclick=e=>{const off=document.body.classList.toggle(name);e.currentTarget.setAttribute('aria-pressed',String(!off))};
if(innerWidth<1200)$('#fold-notes').click();
frame.srcdoc=${json(stageHtml(demo))};
})()`;
  const name = title.replace(/[&<>]/g, (c) => '&#' + c.charCodeAt(0) + ';');
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name} · ${label}</title>${csp}<style>*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;font:14px/1.6 system-ui,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;display:grid;grid-template:44px minmax(0,1fr)/200px minmax(0,1fr) 330px;height:100vh;color:#18212c}body.no-nav{grid-template-columns:0 minmax(0,1fr) 330px}body.no-notes{grid-template-columns:200px minmax(0,1fr) 0}body.no-nav.no-notes{grid-template-columns:0 minmax(0,1fr) 0}.no-nav #nav,.no-notes #notes{visibility:hidden}header{grid-column:1/-1;display:flex;align-items:center;gap:10px;padding:0 14px;border-bottom:1px solid #d3d9e1}header b{margin-right:auto}header button{border:1px solid #c5ccd6;border-radius:6px;background:#fff;padding:4px 10px;font:inherit;cursor:pointer}header button[aria-pressed=false]{color:#66717f}#nav{background:#2b3440;color:#b9c2cc;overflow:auto;padding:6px 0;grid-column:1}#nav h2{font-size:12px;color:#fff;margin:10px 14px 0}#nav b{display:block;padding:12px 14px 4px;font-size:12px}#nav button{display:block;width:100%;text-align:left;padding:7px 20px;border:0;background:none;color:#fff;font:inherit;cursor:pointer}#nav button[aria-current=true]{background:#475264}#middle{min-width:0;grid-column:2}#demo{width:100%;height:100%;border:0;display:block}#wait{padding:40px}#notes{grid-column:3;overflow:auto;padding:12px;border-left:1px solid #d3d9e1}#notes h2{font-size:15px;margin:8px 0}.card{border:1px solid #d3d9e1;border-radius:6px;padding:10px;margin:8px 0}.card p{margin:4px 0}.card small{color:#5a6573}.why{color:#a33a1d}.st{padding:1px 8px;border-radius:99px;background:#e6ebf1;font-size:12px}.s0{background:#dff3e4}.s1{background:#dfe8fb}.s2{background:#fdebd3}#notes img{width:100%;border:1px solid #d3d9e1;margin:6px 0}</style><header><b>${name} · ${label}</b><button id="fold-nav" aria-pressed="true">메뉴</button><button id="fold-notes" aria-pressed="true">정리본</button></header><nav id="nav" aria-label="시연 메뉴"></nav><div id="middle"><iframe id="demo" title="시연 화면" sandbox="allow-scripts"></iframe><p id="wait" hidden>이 화면은 아직 만드는 중입니다. 오른쪽에서 원래 시안을 볼 수 있습니다.</p></div><aside id="notes" aria-label="정리본"></aside><script>${inScript(shell)}</script></html>`;
}
