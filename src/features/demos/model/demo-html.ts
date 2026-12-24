import { demoPermissions } from './demo-address';
import { stillRules, unknownActions, type Demo } from './demo';
import { paintCss, paintRuntime } from './paint-screen';
import { planOf } from './plan';
import { viewsOf } from './source';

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
const $=s=>document.querySelector(s),screens={},views=${json(Object.fromEntries(demo.screens.map((s) => [s.id, viewsOf(s)])))},tables=${json(demo.base.tables)},problems=window.problems=[];
let now='',ctx={},writes=0,first;
// 뒤에 붙는 #묶음은 그 일을 한 코드가 있는 묶음이다. 다른 묶음의 화면으로 옮겨 간 뒤에 난 오류도 원인을 찾는다.
const say=(m,e=new Error())=>{const u=/([a-z]+\\d+):\\d+:\\d+\\)?$/m.exec(e?.stack??'');m=now+': '+m+(u?' #'+u[1]:'');if(!problems.includes(m))problems.push(m)};
// 화면 코드의 이름은 묶음 번호라, 오류가 난 자리를 '묶음:줄:칸'으로 알 수 있다.
const where=e=>{const m=/([a-z]+\\d+):(\\d+):(\\d+)\\)?$/m.exec(e?.stack??'');return m?' @'+m.slice(1).join(':'):''};
const plain=k=>typeof k!=='string'||k in Object.prototype||k==='toJSON'||k==='then';
const rows={};
for(const t of tables){
  const names=t.columns.map(c=>c.name),check=(how,c)=>{if(!plain(c)&&!names.includes(c))say('공통 자료에 없는 열을 '+how+' '+t.name+'.'+c)};
  const row=o=>new Proxy(o,{get:(o,c)=>{check('읽음',c);return o[c]},set:(o,c,v)=>{check('씀',c);writes++;o[c]=v;return true}});
  rows[t.name]=new Proxy(t.rows.map(r=>row(Object.fromEntries(names.map((c,i)=>[c,r[i]??''])))),{set(list,k,v){if(v&&typeof v==='object'&&k!=='length'){for(const c in v)check('씀',c);v=row(v)}writes++;list[k]=v;return true}});
}
const named=(o,what)=>new Proxy(o,{get:(o,k)=>{if(!plain(k)&&!(k in o))say(what+' '+k);return o[k]}});
const db=named(rows,'공통 자료에 없는 표');
const rules={};
function draw(){const el=document.createElement('div');$('#stage').replaceChildren(el);try{screens[now](el,ctx)}catch(e){say('그리지 못함 '+(ctx.view??'')+' '+e.message+where(e),e);el.textContent='이 화면을 그리지 못했습니다.'}}
const closeModal=()=>{const m=$('#modal');m.hidden=true;m.replaceChildren()};
// 지나온 화면. 떠날 때 고른 것(context)을 함께 적어 두어 돌아오면 그대로 보인다. 저장한 자료는 되돌리지 않는다.
const been=[];let step=-1;
// 적어 둘 수 없는 값이 있으면 고른 것 없이 돌아간다. 이동이 멈추지는 않게 한다.
const chosen=()=>{try{return JSON.stringify(Demo.context)}catch{return '{}'}};
const keep=()=>{const at=been[step];if(at&&!at.left)at.context=chosen()};
const reset=kept=>{for(const k in Demo.context)delete Demo.context[k];Object.assign(Demo.context,JSON.parse(kept))};
const enter=()=>{closeModal();draw();scrollTo(0,0);parent.postMessage({screen:now,view:ctx.view,back:step>0,forward:step<been.length-1},'*')};
const move=by=>{const to=been[step+by];if(!to)return;keep();step+=by;to.left=0;reset(to.context);now=to.id;ctx={...to.ctx};enter()};
window.Demo={db,context:{},pictures:{},rules:named(rules,'공통 규칙에 없는 이름'),
  esc:v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),
  screen(id,f){screens[id]=f},
  rule(name,f){rules[name]=(...a)=>f(db,...a)},
  nextId(name){const list=db[name],first=String(list[0]?.id??name+'0'),[,head,tail]=first.match(/^(.*?)(\\d*)$/);let n=list.length;const id=()=>head+String(n).padStart(tail.length,'0');do n++;while(list.some(r=>r.id===id()));return id()},
  go(id,c={}){if(!screens[id]){say('없는 화면으로 이동 '+id);Demo.toast('아직 만들지 못한 화면입니다.');return}keep();now=id;ctx={...c,view:views[id]?.includes(c.view)?c.view:views[id]?.[0]};been.splice(++step,Infinity,{id,ctx:{...ctx}});enter()},
  redraw:()=>draw(),
  unknown:name=>Demo.toast('자료에 동작이 없습니다: '+name),
  missing:names=>Demo.toast('비어 있어 저장하지 않았습니다: '+names.map(n=>n.replace(/[\\s*]+$/,'')).join(', ')),
  toast(m){const t=$('#toast');t.textContent=m;t.hidden=false;clearTimeout(t.timer);t.timer=setTimeout(()=>{t.hidden=true},2500)},
  modal(html,f){const m=$('#modal'),b=document.createElement('div');b.className='mbox';b.setAttribute('role','dialog');b.innerHTML=html;m.replaceChildren(b);m.hidden=false;m.onclick=e=>{if(e.target===m)closeModal()};f?.(b,closeModal)}};
window.made=()=>Object.keys(screens);window.at=()=>({screen:now,view:ctx.view});window.writes=()=>writes;
addEventListener('error',e=>say(e.message+where(e.error),e.error));
addEventListener('unhandledrejection',e=>say(String(e.reason?.message??e.reason)+where(e.reason),e.reason));
addEventListener('message',e=>{if(e.source!==parent)return;if(e.data?.move)return move(e.data.move);if(e.data?.pictures){Demo.pictures=e.data.pictures;return}if(typeof e.data?.go!=='string')return;first??=chosen();if(e.data.fresh){keep();step>=0&&(been[step].left=1);reset(first)}Demo.go(e.data.go,{view:e.data.view})});
})();`;
  const rules = demo.base.rules.map(
    (r) => `<script>Demo.rule(${json(r.name)},${inScript(r.code)}\n)</script>`
  );
  const parts = Object.entries(demo.scripts).map(
    ([unit, s]) => `<script>{${inScript(s)}\n}\n//# sourceURL=${unit}</script>`
  );
  return `<!doctype html><html lang="ko"><meta charset="utf-8">${csp}<style>*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;padding:16px;background:#eceff3;font:14px/1.6 system-ui,'Apple SD Gothic Neo','Malgun Gothic',sans-serif}#modal{position:fixed;inset:0;background:#0006;display:grid;place-items:center;z-index:9}.mbox{background:#fff;padding:20px;border-radius:8px;max-width:94vw;max-height:88vh;overflow:auto}#toast{position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#18212c;color:#fff;padding:10px 16px;border-radius:6px;z-index:10}</style><style>${demo.base.css.replace(/<\/(style)/gi, '<\\/$1')}</style><main id="stage"></main><div id="modal" hidden></div><div id="toast" role="status" hidden></div><script>${inScript(runtime)}</script>${demo.specs ? `<style>${paintCss}</style><script>${inScript(paintRuntime)}</script>` : ''}${rules.join('')}${parts.join('')}<script>parent.postMessage({ready:true},'*')</script></html>`;
}

/** 함께 적힌 팀은 나누고, '운영'과 '운영팀'처럼 끝말만 다르면 자료에 있는 '팀'이 붙은 이름으로 묶는다. */
function oneTeamName(teams: string[], all: string[]) {
  const names = teams.flatMap((t) => t.split(/\s*[&,·/]\s*/)).filter(Boolean);
  return [...new Set(names.map((t) => (all.includes(t + '팀') ? t + '팀' : t)))];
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
  making = false,
  products,
  pictures = {},
  names = {},
}: {
  title: string;
  label: string;
  demo: Demo;
  /** 아직 만드는 중이면 화면에 들어갔는지를 말하지 않는다. */
  making?: boolean;
  /** 묶음 번호 → 자료 이름. */
  products: Record<string, string>;
  pictures?: Record<string, string[]>;
  /** 시안 번호 → 시안 이름. */
  names?: Record<string, string>;
}) {
  const teams = demo.notes.flatMap((n) => n.teams).flatMap((t) => t.split(/\s*[&,·/]\s*/));
  const data = {
    making,
    screens: demo.screens,
    // 근거로 옮긴 원문은 파일에 넣지 않는다. 번호만 남기고 원문은 앱에서 본다.
    notes: demo.notes.map(({ adds: _, proposals = [], ...n }) => ({
      ...n,
      teams: oneTeamName(n.teams, teams),
      proposals: proposals.map(({ round, text }) => ({ round, text })),
    })),
    products,
    pictures,
    names,
    plan: demo.specs ? planOf(demo) : {},
    unknown: unknownActions(demo),
    still: stillRules(demo),
    problems: demo.problems,
    unsure: demo.unsure,
    ready: Object.keys(demo.scripts),
  };
  const shell = `(()=>{
const $=s=>document.querySelector(s),D=${json(data)},frame=$('#demo'),nav=$('#nav'),box=$('#notes'),pick=$('#view');let now='',at='';
const make=(tag,text,cls)=>{const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e};
let product='',menu='';
for(const unit of new Set(D.screens.map(s=>s.unit)))for(const s of D.screens.filter(s=>s.unit===unit)){
  if(D.products[unit]!==product){product=D.products[unit];menu='';nav.append(make('h2',product))}
  if(s.menu!==menu){menu=s.menu;nav.append(make('b',menu))}
  const b=make('button',s.title+(D.ready.includes(unit)?'':' · 만드는 중'));b.dataset.id=s.id;b.onclick=()=>open(s);nav.append(b);
}
const statuses=['합의','방향만 합의','미확정'];
const card=n=>{const c=make('article','','card');if(n.topic)c.append(make('b',n.topic),' ');c.append(make('span',n.status,'st s'+statuses.indexOf(n.status)),make('small',D.making?'':' '+n.shown));
  if(n.talk)c.append(make('p','오간 이야기: '+n.talk));c.append(make('p',(n.talk?'결과: ':'')+n.text));
  if(n.reason)c.append(make('p',n.reason,'why'));
  if(n.lost)c.append(make('p','화면에 두라는 말을 자료에서 찾지 못해 넣지 않음: '+n.lost.join(', '),'why'));
  for(const p of n.proposals??[])c.append(make('p',p.round+'차 자료의 다른 내용: '+p.text,'why'));
  c.append(make('small','근거 '+n.refs.join(', ')));
  // 원문은 이 파일에 없다. 앱 안에서 볼 때만 앱에 청한다.
  if(parent!==window){const b=make('button','원문 보기','src');b.onclick=()=>parent.postMessage({refs:n.refs},'*');c.append(b)}
  return c};
const brief=n=>n.text+(n.status==='합의'?'':' ('+n.status+')');
function summary(){
  const doc=$('#doc');doc.replaceChildren(make('h1','전체 정리'));
  const count=make('p',['합의','방향만 합의','미확정','요청','설명'].map(k=>k+' '+D.notes.filter(n=>n.status===k).length+'건').join(' · '));doc.append(count);
  if(D.making)doc.append(make('p','시연은 아직 만드는 중입니다. 정리한 내용을 먼저 볼 수 있습니다.'));
  const teams=[...new Set(D.notes.flatMap(n=>n.teams))],first=n=>D.screens.find(s=>n.screens.includes(s.id))?.menu;
  doc.append(make('h2','주 내용'));
  for(const menu of [...new Set(D.screens.map(s=>s.menu)),undefined]){
    const mine=D.notes.filter(n=>first(n)===menu&&n.status!=='설명');if(!mine.length)continue;
    const ul=make('ul');for(const topic of new Set(mine.map(n=>n.topic))){const li=make('li',topic),of=mine.filter(n=>n.topic===topic);
      if(topic&&of.length>1){const sub=make('ul');sub.append(...of.map(n=>make('li',brief(n))));li.append(sub);ul.append(li)}
      else ul.append(...of.map(n=>make('li',(topic?topic+': ':'')+brief(n))))}
    if(D.screens.length)doc.append(make('h3',menu??'화면이 없는 내용'));doc.append(ul);
  }
  const planned=D.screens.filter(s=>D.plan[s.id]?.length);
  if(planned.length){doc.append(make('h2','시연 계획 · 화면 '+planned.length+'개'));
    for(const s of planned){const box=make('details'),t=make('table'),row=(tag,cells)=>{const r=make('tr');r.append(...cells.map(c=>make(tag,c)));t.append(r)};box.open=planned.length<5;
      row('th',['누르는 것','되는 일','근거']);for(const p of D.plan[s.id])row('td',[p.what,p.does,p.because]);
      box.append(make('summary',s.menu+' > '+s.title+' · '+D.plan[s.id].length+'가지'),t);doc.append(box)}}
  const list=(title,notes)=>{if(!notes.length)return;doc.append(make('h2',title+' '+notes.length+'건'),...notes.map(card))};
  const lines=(title,items)=>{if(!items.length)return;const ul=make('ul');ul.append(...items.map(x=>make('li',x)));doc.append(make('h2',title+' '+items.length+'건'),ul)};
  list('정해야 할 것',D.notes.filter(n=>n.status==='미확정'||n.status==='방향만 합의'||n.proposals.length));
  if(!D.making&&D.screens.length)list('합의했지만 시연에 없는 것',D.notes.filter(n=>n.status==='합의'&&n.shown==='없음'&&!n.proposals.length));
  lines('정해야 할 것',D.unknown);lines('자료가 정했지만 시연에서 아직 움직이지 않는 규칙',D.still);lines('시안과 다른 채로 남은 것',D.problems);lines('앱이 확인하지 못한 것',D.unsure);
  for(const team of teams)list('팀별 안건 · '+team,D.notes.filter(n=>n.teams.includes(team)));
  list(teams.length?'팀이 적히지 않은 내용':'안건별 내용',D.notes.filter(n=>!n.teams.length));
}
function show(id,view){
  const s=D.screens.find(s=>s.id===id);if(!s)return;now=id;at=s.from.includes(view)?view:s.from[0];
  pick.replaceChildren(...s.from.map(v=>{const o=make('option',D.names[v]??v);o.value=v;return o}));pick.value=at??'';$('#views').hidden=s.from.length<2;
  for(const b of nav.querySelectorAll('button'))b.setAttribute('aria-current',String(b.dataset.id===id));
  const notes=D.notes.filter(n=>n.screens.includes(id));
  box.replaceChildren(make('h2','이 화면의 정리 '+notes.length+'건'));
  if(!notes.length)box.append(make('p','이 화면에 이어진 질문이나 설명이 원본에 없습니다.'));
  const pictures=D.pictures[at]??[];
  box.append(...notes.map(card));
  if(pictures.length)box.append(make('h2','원래 시안'));
  for(const src of pictures){const i=make('img');i.src=src;i.alt='원래 시안';box.append(i)}
  box.scrollTop=0;parent!==window&&parent.postMessage({screen:id},'*');
}
// 시안을 고르거나 다른 제품으로 옮기면 앞에서 고른 것을 잊고 처음 상태로 되돌린다. 남기면 시안과 다른 자료가 보인다.
function open(s,view){if(!$('#doc').hidden)$('#all').click();const was=D.screens.find(x=>x.id===now),fresh=!!view||D.products[was?.unit]!==D.products[s.unit];const ready=D.ready.includes(s.unit);frame.hidden=!ready;$('#wait').hidden=ready;if(ready)frame.contentWindow.postMessage({go:s.id,view,fresh},'*');else show(s.id,view)}
pick.onchange=()=>open(D.screens.find(s=>s.id===now),pick.value);
$('#all').onclick=e=>{const on=$('#doc').hidden;if(on)summary();$('#doc').hidden=!on;$('#stagebox').hidden=on;e.currentTarget.setAttribute('aria-pressed',String(on))};
addEventListener('message',e=>{if(e.source!==frame.contentWindow)return;
  if(e.data?.ready===true){frame.contentWindow.postMessage({pictures:D.pictures},'*');const s=D.screens.find(s=>D.ready.includes(s.unit));if(s)open(s);else $('#all').click()}
  else if(typeof e.data?.screen==='string'){$('#back').disabled=!e.data.back;$('#forward').disabled=!e.data.forward;show(e.data.screen,e.data.view)}});
for(const [button,by] of [['#back',-1],['#forward',1]])$(button).onclick=()=>{if(!$('#doc').hidden)$('#all').click();frame.hidden=false;$('#wait').hidden=true;frame.contentWindow.postMessage({move:by},'*')};
for(const [button,name] of [['#fold-nav','no-nav'],['#fold-notes','no-notes']])$(button).onclick=e=>{const off=document.body.classList.toggle(name);e.currentTarget.setAttribute('aria-pressed',String(!off))};
if(innerWidth<1200)$('#fold-notes').click();
frame.srcdoc=${json(stageHtml(demo))};
})()`;
  const name = title.replace(/[&<>]/g, (c) => '&#' + c.charCodeAt(0) + ';');
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name} · ${label}</title>${csp}<style>*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;font:14px/1.6 system-ui,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;display:grid;grid-template:44px minmax(0,1fr)/200px minmax(0,1fr) 330px;height:100vh;color:#18212c}body.no-nav{grid-template-columns:0 minmax(0,1fr) 330px}body.no-notes{grid-template-columns:200px minmax(0,1fr) 0}body.no-nav.no-notes{grid-template-columns:0 minmax(0,1fr) 0}.no-nav #nav,.no-notes #notes{visibility:hidden}header{grid-column:1/-1;display:flex;align-items:center;gap:10px;padding:0 14px;border-bottom:1px solid #d3d9e1}header b{margin-right:auto}header button{border:1px solid #c5ccd6;border-radius:6px;background:#fff;padding:4px 10px;font:inherit;cursor:pointer}header button:disabled{opacity:.4;cursor:default}header button[id^=fold][aria-pressed=false]{color:#66717f}#all[aria-pressed=true]{background:#18212c;color:#fff}#nav{background:#2b3440;color:#b9c2cc;overflow:auto;padding:6px 0;grid-column:1}#nav h2{font-size:12px;color:#fff;margin:10px 14px 0}#nav b{display:block;padding:12px 14px 4px;font-size:12px}#nav button{display:block;width:100%;text-align:left;padding:7px 20px;border:0;background:none;color:#fff;font:inherit;cursor:pointer}#nav button[aria-current=true]{background:#475264}#middle{min-width:0;min-height:0;grid-column:2}#stagebox{height:100%;display:flex;flex-direction:column}#views{height:36px;flex:none;padding:4px 14px;white-space:nowrap;overflow:hidden;border-bottom:1px solid #d3d9e1}#views select{font:inherit;max-width:70%}#demo{width:100%;flex:1;min-height:0;border:0;display:block}#doc{height:100%;overflow:auto;padding:20px 28px}#doc>*{max-width:900px}#doc h1{font-size:20px;margin:0}#doc h2{font-size:16px;margin:26px 0 6px}#doc h3{font-size:14px;margin:14px 0 0}#doc ul{margin:4px 0;padding-left:20px}#doc summary{cursor:pointer;padding:5px 0}#doc table{width:100%;border-collapse:collapse;margin:4px 0 12px;font-size:13px}#doc th,#doc td{border-bottom:1px solid #d3d9e1;padding:6px 8px;text-align:left;vertical-align:top}#doc th{color:#5a6573;font-weight:600}#doc td:first-child{width:34%}#doc td:last-child{white-space:nowrap}.src{margin-left:8px;border:0;background:none;color:#2456a6;font:inherit;font-size:12px;text-decoration:underline;cursor:pointer}#wait{padding:40px}#notes{grid-column:3;overflow:auto;padding:12px;border-left:1px solid #d3d9e1}#notes h2{font-size:15px;margin:8px 0}.card{border:1px solid #d3d9e1;border-radius:6px;padding:10px;margin:8px 0}.card p{margin:4px 0}.card small{color:#5a6573}.why{color:#a33a1d}.st{padding:1px 8px;border-radius:99px;background:#e6ebf1;font-size:12px}.s0{background:#dff3e4}.s1{background:#dfe8fb}.s2{background:#fdebd3}#notes img{width:100%;border:1px solid #d3d9e1;margin:6px 0}</style><header><button id="back" disabled>← 뒤로</button><button id="forward" disabled>앞으로 →</button><b>${name} · ${label}</b><button id="all" aria-pressed="false">전체 정리</button><button id="fold-nav" aria-pressed="true">메뉴</button><button id="fold-notes" aria-pressed="true">정리본</button></header><nav id="nav" aria-label="시연 메뉴"></nav><div id="middle"><article id="doc" aria-label="전체 정리" hidden></article><div id="stagebox"><label id="views" hidden>시안 상태 <select id="view"></select></label><iframe id="demo" title="시연 화면" sandbox="${demoPermissions}"></iframe><p id="wait" hidden>이 화면은 아직 만드는 중입니다. 오른쪽에서 원래 시안을 볼 수 있습니다.</p></div></div><aside id="notes" aria-label="정리본"></aside><script>${inScript(shell)}</script></html>`;
}
