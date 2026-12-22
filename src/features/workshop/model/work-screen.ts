import type { Work, WorkTable } from './ai-schema';
import { escapeText as e } from './escape-text';
import {
  contextArea,
  labels,
  partArea,
  partId,
  selectable,
  workProblem,
  type Part,
} from './work-rules';

/**
 * 업무 목록 화면. AI가 html에 놓은 자리(data-list, data-register, data-detail, data-context)에
 * 앱이 검색란·표·등록란·상세를 그리고, 아래의 고정 실행 코드가 규칙대로 동작시킨다.
 * AI가 쓴 값은 글자로만 넣으며 실행 코드로 쓰지 않는다.
 */
const slots = { list: 'data-list', register: 'data-register', detail: 'data-detail' } as const;
export const slotAttributes = [...Object.values(slots), 'data-context'];

const field = (label: string, control: string, note = '') =>
  `<label class="work-field"><span>${e(label)}${note && ` <small>${note}</small>`}</span>${control}</label>`;
const select = (id: string, options: string[], first: string) =>
  `<select id="${id}"><option value="">${e(first)}</option>${options.map((o) => `<option>${e(o)}</option>`).join('')}</select>`;
const errorLine = (id: string) => `<p id="${id}" class="work-error" role="alert" hidden></p>`;
const notice = '<p class="work-notice" role="status"></p>';

function listHtml(t: WorkTable) {
  const id = (part: string) => partId(t, part);
  const search =
    t.search &&
    `<div class="work-panel work-search" role="search" aria-label="${e(t.title)} 검색" id="${id('search')}" data-area="${e(partArea(t, 'search'))}">
${field(
  '검색 조건',
  `<select id="${id('by')}"><option value="">${t.search.required ? '조건 선택' : '전체 조건'}</option>${t.search.columns.map((c) => `<option value="${c}">${e(labels(t, [c]))}</option>`).join('')}</select>`,
  t.search.required ? '필수' : ''
)}
${field('검색어', `<input id="${id('query')}" type="text" autocomplete="off" aria-describedby="${id('search-error')}" placeholder="${(t.search.match === '부분' ? '일부만 입력해도 찾습니다' : '전체를 정확히 입력하세요') + (t.search.multiple ? ' · 여러 건은 ;로 구분' : '')}">`)}
<div class="work-actions"><button type="button" id="${id('find')}">검색</button><button type="button" class="work-quiet" id="${id('clear')}">초기화</button></div>
${errorLine(id('search-error'))}</div>`;
  return `${search ?? ''}${notice}<div class="work-panel work-result"><p class="work-count" role="status" id="${id('count')}"></p>
<table role="table" aria-label="${e(t.title)} 목록" id="${id('table')}"><thead role="rowgroup"><tr role="row">${t.columns
    .filter((c) => c.list)
    .map((c) => `<th role="columnheader" scope="col">${e(c.label)}</th>`)
    .join('')}</tr></thead><tbody role="rowgroup"></tbody></table>
<p class="work-empty" id="${id('empty')}" hidden>${e(t.search?.empty ?? '표시할 내용이 없습니다.')}</p></div>`;
}
function registerHtml(t: WorkTable, shared: string[]) {
  const control = (i: number) => {
    const c = t.columns[i]!;
    const id = partId(t, 'field-' + c.id);
    if (shared.includes(c.id)) return select(id, [], c.label + ' 선택');
    if (c.type === 'select') return select(id, selectable(t, i), '선택하세요');
    return `<input id="${id}" type="${c.type}" autocomplete="off">`;
  };
  return `<div class="work-panel work-register" role="group" aria-label="${e(t.title)} 등록">
<div class="work-fields">${t.columns
    .map((c, i) => (c.type === 'auto' ? '' : field(c.label, control(i), c.required ? '필수' : '')))
    .join('')}</div>
${t.unique
  .map(
    (u) =>
      `<p class="work-rule">${e(labels(t, u.columns))}이 모두 같은 ${e(t.title)}는 한 건만 등록됩니다.${u.assumed ? ' <b>가정 · 합의 필요</b>' : ''}</p>`
  )
  .join('')}
${errorLine(partId(t, 'register-error'))}
<div class="work-actions"><button type="button" id="${partId(t, 'save')}">${e(t.register!.label)}</button></div></div>`;
}
const detailHtml = (t: WorkTable) =>
  `${notice}<div class="work-panel work-detail"><p class="work-empty">목록에서 ${e(t.title)}을(를) 고르면 자세한 내용이 표시됩니다.</p><dl id="${partId(t, 'facts')}" hidden></dl></div><div class="work-actions"><button type="button" class="work-quiet" id="${partId(t, 'back')}">목록으로</button></div>`;

/** 자리마다 화면을 그려 넣는다. 자리와 규칙이 맞지 않으면 이유를 담아 던진다. */
export function drawWork(root: DocumentFragment, work: Work | null | undefined) {
  const problem = (reason: string): never => {
    throw Error('AI가 만든 업무 목록의 규칙이 맞지 않습니다: ' + reason + '. 다시 시도하세요.');
  };
  const marked = root.querySelectorAll(slotAttributes.map((a) => '[' + a + ']').join());
  if (!work) {
    if (marked.length) problem('목록 자료가 없습니다');
    return;
  }
  const wrong = workProblem(work);
  if (wrong) problem(wrong);
  let used = 0;
  const place = (attribute: string, name: string | undefined, needed: boolean, what: string) => {
    const found = Array.from(root.querySelectorAll<HTMLElement>('[' + attribute + ']')).filter(
      (el) => !name || el.getAttribute(attribute) === name
    );
    if (found.length > 1) problem(what + ' 자리가 여러 곳입니다');
    if (needed && !found.length) problem(what + ' 자리가 없습니다');
    const slot = found[0];
    if (!slot) return;
    if (!needed) problem(what + ' 규칙이 없는데 자리가 있습니다');
    if (!slot.matches('div') || slot.childNodes.length) problem(what + ' 자리는 빈 div여야 합니다');
    used++;
    return slot;
  };
  const shared = work.context.map((c) => c.column);
  const fill = (t: WorkTable, part: Part, slot: HTMLElement | undefined, html: string) => {
    if (!slot) return;
    slot.dataset.area = partArea(t, part);
    slot.classList.add('work-part');
    slot.innerHTML = html;
  };
  for (const t of work.tables) {
    fill(t, 'list', place(slots.list, t.id, true, t.title + ' 목록'), listHtml(t));
    const register = place(slots.register, t.id, !!t.register, t.title + ' 등록');
    if (register) fill(t, 'register', register, registerHtml(t, shared));
    if (root.querySelector(`[${slots.detail}="${t.id}"]`))
      fill(t, 'detail', place(slots.detail, t.id, true, t.title + ' 상세'), detailHtml(t));
  }
  const context = place('data-context', undefined, shared.length > 0, '공통 선택');
  if (context) {
    if (context.closest('[data-screen]')) problem('공통 선택은 화면마다 보이는 공통 메뉴에 둡니다');
    context.dataset.area = contextArea;
    context.classList.add('work-context');
    context.setAttribute('role', 'group');
    context.setAttribute('aria-label', '공통 선택');
    context.innerHTML = work.context
      .map((c) => field(c.label, select('work-pick-' + c.column, [], '전체 ' + c.label)))
      .join('');
  }
  if (used !== marked.length) problem('자료가 없는 목록 자리가 있습니다');
  const ids = Array.from(root.querySelectorAll('[id]'), (el) => el.id);
  if (new Set(ids).size !== ids.length) problem('화면 요소의 이름이 겹칩니다');
}

export const workStyle = `
main{--work-accent:#1f4e79;--work-line:#d9dfe7;--work-soft:#f4f6f9;--work-dim:#566273}
[data-common]{display:flex;flex-wrap:wrap;gap:12px 24px;align-items:center;padding:12px 16px;margin-bottom:20px;border:1px solid var(--work-line);border-radius:10px;background:#fff}
[data-common] nav{display:flex;flex-wrap:wrap;gap:4px}
[data-common] nav button{padding:8px 14px;border:0;border-radius:6px;background:none;color:inherit}
[data-common] nav button:hover{background:var(--work-soft)}
[data-common] nav button[aria-current=page]{background:var(--work-accent);color:#fff;font-weight:650}
.work-context{display:flex;flex-wrap:wrap;gap:8px 16px;margin-left:auto}
.work-context .work-field{display:flex;align-items:center;gap:8px}
.work-part{display:grid;gap:14px;min-width:0;font-size:15px}
.work-panel{padding:16px;border:1px solid var(--work-line);border-radius:10px;background:#fff;min-width:0}
.work-field{display:grid;gap:4px;min-width:0}
.work-field>span{font-size:13px;font-weight:650;color:var(--work-dim)}
.work-field small{color:#a33a1d;font-weight:650}
.work-field input,.work-field select{width:100%;min-height:42px;padding:8px 10px;border:1px solid #b6c0cc;border-radius:6px;background:#fff;color:inherit}
.work-context .work-field select{width:auto;min-height:38px;padding:6px 10px}
.work-field [aria-invalid=true]{border-color:#b3261e;box-shadow:0 0 0 1px #b3261e}
.work-search{display:grid;grid-template-columns:minmax(130px,200px) minmax(0,1fr) auto;gap:12px;align-items:end}
.work-search .work-error{grid-column:1/-1}
.work-actions{display:flex;flex-wrap:wrap;gap:8px}
.work-part button{min-height:42px;padding:8px 18px;border:1px solid var(--work-accent);border-radius:6px;background:var(--work-accent);color:#fff;font-weight:650}
.work-part button.work-quiet{background:#fff;color:var(--work-accent)}
.work-part table{width:100%;border-collapse:collapse}
.work-part th,.work-part td{padding:10px 12px;border-bottom:1px solid var(--work-line);text-align:left;vertical-align:middle}
.work-part th{background:var(--work-soft);font-size:13px;color:var(--work-dim);white-space:nowrap}
.work-part tbody tr:hover{background:var(--work-soft)}
.work-part tbody tr[aria-selected=true]{background:#e9f0f8;box-shadow:inset 3px 0 var(--work-accent)}
.work-part button.work-open{min-height:32px;padding:4px 0;border:0;background:none;color:var(--work-accent);text-decoration:underline;text-underline-offset:3px;text-align:left}
.work-tag{display:inline-block;padding:2px 10px;border-radius:99px;background:#e6ebf1;font-size:13px;white-space:nowrap}
.work-count{margin:0 0 10px;font-weight:650}
.work-empty{margin:0;padding:28px 12px;text-align:center;color:var(--work-dim)}
.work-error{margin:0;padding:10px 12px;border-radius:6px;background:#fcebe9;color:#8c1d18;font-weight:600}
.work-notice{margin:0;padding:10px 12px;border-radius:6px;background:#e7f3ea;color:#1c5a2b;font-weight:600}
.work-notice:empty{display:none}
.work-rule{margin:14px 0;color:var(--work-dim);font-size:14px}.work-rule b{color:#8a3411}
.work-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px}
.work-register .work-error{margin-bottom:14px}
.work-detail dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:18px;margin:0}
.work-detail dt{font-size:13px;font-weight:650;color:var(--work-dim)}.work-detail dd{margin:2px 0 0}
main :is(button,input,select,summary):focus-visible{outline:3px solid #e08a3c;outline-offset:2px}
@media(max-width:640px){
.work-search{grid-template-columns:minmax(0,1fr)}.work-context{margin-left:0;width:100%}.work-context .work-field{flex:1 1 130px;display:grid}.work-context .work-field select{width:100%}
.work-part table,.work-part tbody,.work-part tr,.work-part td{display:block}
.work-part thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.work-part tbody tr{padding:10px 0;border-bottom:1px solid var(--work-line)}
.work-part td{display:grid;grid-template-columns:88px minmax(0,1fr);gap:8px;padding:3px 4px;border:0;justify-items:start}
.work-part td::before{content:attr(data-label);font-size:13px;color:var(--work-dim)}
}
`;

/** 시연 문서 안에서 도는 고정 코드. 바깥의 main과 show(화면 이름)를 쓴다. */
export const workScript = (work: Work) => `
const work=${JSON.stringify(work).replaceAll('<', '\\u003c')}
const plain=s=>String(s).normalize('NFKC').replace(/\\s+/g,'').toLowerCase()
const byId=id=>document.getElementById(id)
const part=(t,name)=>byId('work-'+t.id+'-'+name)
const at=(t,id)=>t.columns.findIndex(c=>c.id===id)
const slot=(t,kind)=>main.querySelector('[data-'+kind+'="'+t.id+'"]')
const screenOf=el=>el.closest('[data-screen]')
const shared=work.context.map(c=>c.column)
const picks=()=>shared.map(id=>byId('work-pick-'+id))
// 조작 확인 중에는 바깥 화면의 초점을 빼앗지 않는다.
let checking=false
const focus=el=>{if(el&&!checking)el.focus()}
let data
function reset(){
 data=new Map(work.tables.map(t=>[t.id,{rows:t.rows.map(cells=>({cells:[...cells],added:false})),search:null,selected:null}]))
 for(const pick of picks())pick.value=''
 for(const t of work.tables){
  if(t.search){part(t,'by').value='';part(t,'query').value='';fail(t,'search')}
  if(t.register){for(const c of t.columns)if(part(t,'field-'+c.id))part(t,'field-'+c.id).value='';fail(t,'register')}
 }
 tell()
 fillPicks();drawAll()
}
function options(select,values){
 const chosen=select.value
 select.replaceChildren(select.options[0],...[...new Set(values)].map(value=>new Option(value,value)))
 select.value=values.includes(chosen)?chosen:''
}
// 앞의 선택(공연)에 있는 값(회차)만 다음 선택지로 보여 준다.
function narrow(selects,tables){
 selects.forEach((select,i)=>{
  if(!select)return
  options(select,tables.flatMap(t=>at(t,shared[i])<0?[]:data.get(t.id).rows.filter(row=>shared.slice(0,i).every((id,k)=>at(t,id)<0||!selects[k]?.value||row.cells[at(t,id)]===selects[k].value)).map(row=>row.cells[at(t,shared[i])])))
 })
}
const formPicks=t=>shared.map(id=>part(t,'field-'+id))
function fillPicks(){
 narrow(picks(),work.tables)
 for(const t of work.tables)if(t.register)fillForm(t)
}
function fillForm(t){
 const selects=formPicks(t)
 selects.forEach((select,i)=>{narrow(selects,[t]);if(select&&[...select.options].some(o=>o.value===picks()[i].value))select.value=picks()[i].value})
 narrow(selects,[t])
}
const inContext=(t,cells)=>shared.every((id,i)=>at(t,id)<0||!picks()[i].value||cells[at(t,id)]===picks()[i].value)
function matches(t,cells){
 const search=data.get(t.id).search
 if(!search||!search.words.length)return true
 const targets=search.by?[search.by]:t.search.columns
 return targets.some(id=>{const cell=plain(cells[at(t,id)]);return search.words.some(word=>t.search.match==='부분'?cell.includes(word):cell===word)})
}
const visible=t=>data.get(t.id).rows.filter(row=>inContext(t,row.cells)&&matches(t,row.cells))
function node(tag,text,parent){const el=document.createElement(tag);el.textContent=text;parent.append(el);return el}
// 시연하는 사람이 넣은 값은 의견에 붙는 화면 이미지에서 가린다.
const mask=(el,row)=>{if(row.added)el.dataset.mask='•••'}
function draw(t){
 const state=data.get(t.id),rows=visible(t),body=part(t,'table').tBodies[0]
 body.replaceChildren()
 for(const row of rows){
  const number=state.rows.indexOf(row)+1,tr=node('tr','',body)
  tr.id='work-'+t.id+'-row-'+number
  tr.dataset.area=tr.id+' · '+t.title+' '+number+'번째 행'
  tr.setAttribute('role','row')
  if(slot(t,'detail'))tr.setAttribute('aria-selected',String(row===state.selected))
  t.columns.forEach((c,i)=>{
   if(!c.list)return
   const td=node('td','',tr)
   td.setAttribute('role','cell');td.dataset.label=c.label
   const opens=i===0&&slot(t,'detail')
   const el=node(opens?'button':'span',row.cells[i],td)
   mask(el,row)
   if(opens){el.type='button';el.className='work-open';el.onclick=()=>openRow(t,row)}
   else if(c.type==='select'&&row.cells[i])el.className='work-tag'
  })
 }
 part(t,'table').hidden=!rows.length
 part(t,'empty').hidden=!!rows.length
 part(t,'count').textContent=t.title+' '+rows.length+'건'+(state.search?.words.length?' · 검색 결과':'')
 const facts=part(t,'facts')
 if(!facts)return
 const row=state.selected
 facts.replaceChildren()
 facts.hidden=!row
 facts.previousElementSibling.hidden=!!row
 if(row)t.columns.forEach((c,i)=>{const pair=node('div','',facts);node('dt',c.label,pair);mask(node('dd',row.cells[i]||'-',pair),row)})
}
function drawAll(){work.tables.forEach(draw);dispatchEvent(new Event('resize'))}
function tell(el,text=''){
 main.querySelectorAll('.work-notice').forEach(n=>n.textContent='')
 if(!el)return
 const line=el.querySelector('.work-notice')
 line.textContent=text;line.dataset.mask='등록 안내'
}
function fail(t,kind,text='',ids=[]){
 const el=part(t,kind+'-error')
 el.textContent=text;el.hidden=!text
 el.dataset.mask=text.split(' (')[0]
 slot(t,kind==='search'?'list':kind).querySelectorAll('[aria-invalid]').forEach(x=>x.removeAttribute('aria-invalid'))
 const wrong=ids.map(id=>part(t,id))
 wrong.forEach(x=>x.setAttribute('aria-invalid','true'))
 focus(wrong[0])
}
function open(el){const screen=screenOf(el);if(screen.hidden)show(screen.dataset.screen)}
function openRow(t,row,text=''){
 data.get(t.id).selected=row
 drawAll()
 const detail=slot(t,'detail')
 open(detail)
 tell(detail,text)
 if(screenOf(detail)!==screenOf(slot(t,'list'))||text)focus(part(t,'back'))
}
function backToList(t){
 open(slot(t,'list'))
 const row=data.get(t.id).selected
 focus(row&&byId('work-'+t.id+'-row-'+(data.get(t.id).rows.indexOf(row)+1))?.querySelector('button'))
}
function find(t){
 const by=part(t,'by').value,query=part(t,'query').value
 if(t.search.required&&!by)return fail(t,'search','검색 조건을 먼저 고르세요.',['by'])
 fail(t,'search');tell()
 data.get(t.id).search={by,words:(t.search.multiple?query.normalize('NFKC').split(';'):[query]).map(plain).filter(Boolean)}
 drawAll()
}
function clear(t){
 part(t,'by').value='';part(t,'query').value='';data.get(t.id).search=null
 fail(t,'search');tell();drawAll()
}
function nextNumber(t,i){
 const cells=data.get(t.id).rows.map(row=>row.cells[i]),last=cells.at(-1).match(/^(.*?)(\\d+)$/s)
 return last[1]+String(cells.map(cell=>BigInt(cell.match(/\\d+$/)[0])).reduce((x,y)=>x>y?x:y)+1n).padStart(last[2].length,'0')
}
function register(t){
 const state=data.get(t.id),fields=t.columns.map(c=>part(t,'field-'+c.id))
 const name=c=>'field-'+c.id
 const broken=t.columns.filter((c,i)=>fields[i]?.validity.badInput)
 if(broken.length)return fail(t,'register',broken.map(c=>c.label).join(', ')+'의 형식을 확인하세요.',broken.map(name))
 const missing=t.columns.filter((c,i)=>c.required&&fields[i]&&!fields[i].value.trim())
 if(missing.length)return fail(t,'register',missing.map(c=>c.label).join(', ')+' 항목을 입력하세요.',missing.map(name))
 const cells=fields.map((el,i)=>el?el.value.trim():nextNumber(t,i))
 for(const rule of t.unique){
  const same=state.rows.find(row=>rule.columns.every(id=>plain(cells[at(t,id)])&&plain(row.cells[at(t,id)])===plain(cells[at(t,id)])))
  if(same)return fail(t,'register',rule.message+' (먼저 등록된 '+t.title+': '+same.cells[0]+')',[...rule.columns].sort((a,b)=>shared.includes(a)-shared.includes(b)).map(id=>'field-'+id).filter(id=>part(t,id)))
 }
 fail(t,'register')
 const row={cells,added:true}
 state.rows.push(row)
 for(const el of fields)if(el)el.value=''
 // 등록한 건이 목록에 보이도록, 가리는 선택과 검색만 바꾸고 알린다.
 const notes=[t.title+' '+cells[0]+' 등록을 마쳤습니다.']
 fillPicks()
 if(!inContext(t,cells)){
  shared.forEach((id,i)=>{if(at(t,id)>=0&&picks()[i].value){picks()[i].value=cells[at(t,id)];fillPicks()}})
  notes.push('공통 선택을 등록한 '+work.context.filter(c=>at(t,c.column)>=0).map(c=>c.label).join('·')+'로 바꿨습니다.')
 }
 if(!matches(t,cells)){clear(t);notes.push('목록의 검색 조건을 지웠습니다.')}
 if(slot(t,'detail'))return openRow(t,row,notes.join(' '))
 drawAll()
 open(slot(t,'list'))
 tell(slot(t,'list'),notes.join(' '))
}
// 한글을 조합하는 중의 Enter는 글자를 확정하는 입력이므로 실행하지 않는다.
const onEnter=(el,run)=>el.addEventListener('keydown',e=>{if(e.key!=='Enter'||e.isComposing||!e.target.matches('input'))return;e.preventDefault();run()})
picks().forEach(pick=>pick.onchange=()=>{fillPicks();tell();drawAll()})
for(const t of work.tables){
 if(t.search){
  part(t,'find').onclick=()=>find(t)
  part(t,'clear').onclick=()=>clear(t)
  onEnter(part(t,'search'),()=>find(t))
 }
 if(t.register){
  part(t,'save').onclick=()=>register(t)
  onEnter(slot(t,'register'),()=>register(t))
  formPicks(t).forEach(select=>{if(select)select.onchange=()=>narrow(formPicks(t),[t])})
 }
 if(slot(t,'detail'))part(t,'back').onclick=()=>backToList(t)
}
// 조작 확인: 바깥에서 받은 단계를 실제 입력란과 버튼에 넣고, 화면에 보이는 결과를 기대 결과와 비교한다.
const enter=(el,value)=>{
 el.value=value
 if(el.value!==value)throw Error('‘'+value+'’을(를) 넣을 수 없음')
 el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))
}
const steps={
 pick:(t,s)=>enter(byId('work-pick-'+s.column),s.value),
 search(t,s){
  open(slot(t,'list'));enter(part(t,'by'),s.by);enter(part(t,'query'),s.query)
  if(s.enter)part(t,'query').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))
  else part(t,'find').click()
 },
 register(t,s){
  open(slot(t,'register'))
  const order=t.columns.map((c,i)=>i).sort((a,b)=>(shared.indexOf(t.columns[a].id)+1||9)-(shared.indexOf(t.columns[b].id)+1||9))
  for(const i of order)if(part(t,'field-'+t.columns[i].id))enter(part(t,'field-'+t.columns[i].id),s.values[i])
  part(t,'save').click()
 },
 open(t,s){open(slot(t,'list'));if(slot(t,'detail'))part(t,'table').tBodies[0].rows[s.row].querySelector('button').click()},
 back(t){if(slot(t,'detail'))part(t,'back').click()}
}
const seen=el=>!!el&&!el.closest('[hidden]')
const textOf=el=>seen(el)?el.textContent:''
function observe(t){
 const error=['search','register'].map(kind=>textOf(part(t,kind+'-error'))).join('')
 const detail=[...slot(t,'detail')?.querySelectorAll('dd')||[]].filter(seen).map(el=>el.textContent==='-'?'':el.textContent)
 open(slot(t,'list'))
 return {error,detail,empty:textOf(part(t,'empty')),rows:[...part(t,'table').tBodies[0].rows].filter(seen).map(tr=>[...tr.cells].map(td=>td.textContent))}
}
function operate({id,table,steps:list,expect}){
 const t=work.tables.find(t=>t.id===table)
 try{
  reset()
  for(const s of list)steps[s.do](t,s)
  const got=observe(t)
  const ok=Object.keys(expect).every(key=>key==='error'&&expect.error?got.error.includes(expect.error):JSON.stringify(got[key])===JSON.stringify(expect[key]))
  return {id,ok,actual:got.error||t.title+' '+got.rows.length+'건'}
 }catch(e){return {id,ok:false,actual:'조작할 수 없음 · '+e.message}}
}
addEventListener('message',e=>{
 if(e.source!==parent||!Array.isArray(e.data?.operate))return
 checking=true
 const first=main.querySelector('[data-screen]:not([hidden])').dataset.screen
 const operated=e.data.operate.map(operate)
 reset();show(first)
 checking=false
 parent.postMessage({operated},'*')
})
reset()
`;
