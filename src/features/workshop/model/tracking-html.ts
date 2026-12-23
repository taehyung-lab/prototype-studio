import type { Meeting } from './meeting';
import { casesOf, coverageRows, coverageSummary } from './demo-coverage';
import { evidenceWarning, uncheckedScope } from './generation-input';
import { escapeText } from './escape-text';
import { prototypeHtml } from './prototype';
import {
  decisionGroups,
  proposalText,
  statusCounts,
  trackingRows,
  type TrackingRow,
} from './tracking';

const reasons = (r: TrackingRow) =>
  [r.scope, r.review, proposalText(r), r.question].filter(Boolean).join(' ');

/**
 * 내려받는 합의 시연본. 한 파일에 시연 화면, 합의 추적표, 결정 필요 목록을 담아 팀이 같은 방향으로 이해했는지 확인한다.
 * 추적표의 '화면 n곳'을 누르면 시연 탭으로 옮겨 그 위치를 표시한다. 의견 핀과 댓글은 넣지 않는다.
 * 네트워크 없이 열리며, 시연은 srcdoc iframe 안에서 위치 보기 연결 코드(view)만 실행한다.
 */
export function trackingHtml(m: Meeting, n: number, round?: number) {
  const v = m.versions[n - 1];
  if (!v) throw Error('version');
  const rows = trackingRows(v.notes.points, m.sources, v);
  const counts = statusCounts(rows);
  const hasPlan = rows.some((r) => r.plan);
  const warning = evidenceWarning(m, v);
  const unchecked = uncheckedScope(v);
  const groups = decisionGroups(rows);
  const coverage = coverageRows(v, m.sources, undefined);
  // 조작 확인은 저장된 결과가 아니라 이 파일을 연 브라우저에서 실제로 조작해 채운다.
  const operations = {
    cases: casesOf(v),
    targets: coverage.map(({ id, text, status, operation, unsupported, evidence, areas }) => ({
      id,
      text,
      status,
      operation,
      unsupported,
      evidence,
      areas,
    })),
  };
  const operationCell = (id: string) => {
    const target = coverage.find((r) => r.id === id);
    if (!target) return '-';
    return `<span data-operation="${escapeText(id)}">${target.operation}</span>${target.unsupported ? `<small>${escapeText(target.unsupported)}</small>` : ''}`;
  };
  const row = (r: TrackingRow) =>
    `<tr data-status="${escapeText(r.status)}" id="row-${escapeText(r.id)}">
<th scope="row">${escapeText(r.id)}</th><td>${escapeText(r.session || '-')}</td>
<td>${escapeText(r.text)} ${escapeText(reasons(r))}${r.inAgreementDoc ? ' <span class="tag doc">합의서 확인</span>' : ''}${r.shown ? '' : ' <span class="tag off">시연 제외</span>'}
${r.hasRefs ? `<details><summary>${r.evidence.length ? '근거 ' + r.evidence.length + '줄' : '근거 확인 안 됨'}</summary>${r.evidence.map((e) => `<p><b>${escapeText(e.ref)}</b> ${escapeText(e.line)}</p>`).join('')}</details>` : ''}</td>
<td><span class="status">${escapeText(r.status)}</span></td><td>${escapeText(r.owner || '-')}</td>
${hasPlan ? `<td>${r.plan ? escapeText(r.plan.state) + (r.plan.note ? '<small>' + escapeText(r.plan.note) + '</small>' : '') : '-'}</td>` : ''}
<td>${r.areas.length ? `<button type="button" data-areas="${escapeText(JSON.stringify(r.areas))}">화면 ${r.areas.length}곳</button>` : r.shown ? '연결된 화면 없음' : '-'}</td><td>${operationCell(r.id)}</td></tr>`;
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none'; base-uri 'none'"><title>${escapeText(v.notes.title)} 합의 시연본 v${n}</title>
<style>*{box-sizing:border-box}body{margin:0;font:15px/1.6 "Helvetica Neue","Apple SD Gothic Neo",sans-serif;color:#1b1b1b;background:#f6f5f2}header{padding:20px 28px 0;background:#fff;border-bottom:1px solid #ddd}h1{margin:0;font-size:22px}header p{margin:4px 0 12px;color:#555}#coverage{margin:0 0 12px;font-weight:600}header p.warning{color:#8a3411;font-weight:600}nav button,.filters button{font:inherit;border:1px solid #bbb;background:#fff;padding:6px 14px;cursor:pointer}nav button[aria-selected=true],.filters button[aria-pressed=true]{background:#613c2c;border-color:#613c2c;color:#fff}nav{display:flex;gap:4px}main>section{padding:20px 28px}iframe{width:100%;height:78vh;border:1px solid #ccc;background:#fff}.filters{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}table{width:100%;border-collapse:collapse;background:#fff}th,td{border-bottom:1px solid #e3e3e3;padding:8px;text-align:left;vertical-align:top}thead th{background:#efece6;position:sticky;top:0}.status{white-space:nowrap;font-weight:600}tr[data-status="합의"] .status{color:#245c2f}tr[data-status="방향만 합의"] .status{color:#1f4f8a}tr[data-status="미확정"] .status{color:#a33a1d}.tag{font-size:12px;border:1px solid #999;padding:0 5px;margin-left:4px;white-space:nowrap}.tag.doc{border-color:#245c2f;color:#245c2f}.tag.off{color:#777}details{font-size:13px;color:#444}details p{margin:2px 0}small{display:block;color:#666}td button{font:inherit;cursor:pointer}.group{background:#fff;padding:12px 16px;margin-bottom:12px;border:1px solid #e3e3e3}.group h2{font-size:17px;margin:0 0 6px}.demo{display:flex;gap:12px;margin-top:8px}.demo iframe{flex:1;min-width:0}#evidence{width:300px;height:78vh;overflow:auto;background:#fff;border:1px solid #ccc;padding:12px 16px}#evidence article{border-top:1px solid #e3e3e3;padding:10px 0}#evidence p{margin:2px 0}#evidence blockquote{margin:6px 0;padding:6px 10px;background:#f6f5f2;font-size:13px}#demo>button{font:inherit;padding:6px 14px;margin-right:6px;cursor:pointer}[data-operation]{white-space:nowrap;font-weight:600}.runner{position:fixed;left:-4000px;top:0;width:1200px;height:800px}@media(max-width:820px){header{padding:14px 14px 0}main>section{padding:14px}nav{flex-wrap:wrap}#table{overflow:auto}#evidence{position:fixed;inset:auto 0 0;z-index:9;width:auto;height:auto;max-height:70vh;border-radius:16px 16px 0 0;box-shadow:0 -8px 30px #0003}}[hidden]{display:none!important}</style>
<header><h1>${escapeText(v.notes.title)}</h1><p>${escapeText(v.notes.date)} · ${round ? round + '차 시연 · ' : ''}v${n}${v.createdAt ? ' · ' + escapeText(v.createdAt.slice(0, 16).replace('T', ' ')) + ' 생성' : ''} · 항목 ${rows.length}개 · ${counts.map((c) => escapeText(c.state) + ' ' + c.count).join(' · ')}</p>${warning ? `<p class="warning" role="note">${escapeText(warning)}</p>` : ''}${unchecked.length ? `<details><summary>확인하지 않은 범위 ${unchecked.length}건</summary>${unchecked.map((x) => `<p>${escapeText(x)}</p>`).join('')}</details>` : ''}
<div id="coverage" role="status">${escapeText(coverageSummary(coverage))}</div>
<nav role="tablist"><button role="tab" aria-selected="true" data-tab="demo">시연 화면</button><button role="tab" aria-selected="false" data-tab="table">합의 추적표</button><button role="tab" aria-selected="false" data-tab="decisions">결정 필요 ${groups.reduce((n, g) => n + g.items.length, 0)}</button></nav></header>
<main><section id="demo" role="tabpanel" aria-label="시연 화면"><button id="inspect" aria-pressed="false">화면에서 근거 찾기</button><button id="evidence-toggle" aria-expanded="false" aria-controls="evidence">이 화면 근거</button><span id="hint" role="status"></span><div class="demo"><iframe title="시연" sandbox="allow-scripts" srcdoc="${escapeText(prototypeHtml(v, 'view'))}"></iframe><aside id="evidence" aria-label="이 화면 근거" hidden></aside></div></section>
<section id="table" role="tabpanel" aria-label="합의 추적표" hidden><div class="filters"><button type="button" aria-pressed="true" data-filter="">전체 ${rows.length}</button>${counts.map((c) => `<button type="button" aria-pressed="false" data-filter="${escapeText(c.state)}">${escapeText(c.state)} ${c.count}</button>`).join('')}</div>
<table><thead><tr><th>키</th><th>회차</th><th>항목</th><th>상태</th><th>다음 담당</th>${hasPlan ? '<th>개발 기획</th>' : ''}<th>시연 위치</th><th>조작 확인</th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table></section>
<section id="decisions" role="tabpanel" aria-label="결정 필요" hidden>${groups.length ? groups.map((g) => `<div class="group"><h2>${escapeText(g.owner)} · ${g.items.length}건</h2><ul>${g.items.map((r) => `<li><b>${escapeText(r.id)}</b> [${escapeText(r.status)}${r.session ? ' · ' + escapeText(r.session) : ''}] ${escapeText(r.text)} ${escapeText(reasons(r))} ${escapeText(r.plan?.note ?? '')}</li>`).join('')}</ul></div>`).join('') : '<p>결정이 필요한 항목이 없습니다.</p>'}</section></main>
<script>
const tabs=[...document.querySelectorAll('[role=tab]')]
function show(name){for(const t of tabs){t.setAttribute('aria-selected',String(t.dataset.tab===name));document.getElementById(t.dataset.tab).hidden=t.dataset.tab!==name}}
tabs.forEach(t=>t.onclick=()=>show(t.dataset.tab))
document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{
 document.querySelectorAll('[data-filter]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)))
 document.querySelectorAll('tbody tr').forEach(r=>r.hidden=!!b.dataset.filter&&r.dataset.status!==b.dataset.filter)
})
const frame=document.querySelector('iframe')
const inspect=document.getElementById('inspect'),hint=document.getElementById('hint')
function inspecting(on){
 inspect.setAttribute('aria-pressed',String(on))
 hint.textContent=on?' 근거를 볼 버튼이나 항목을 누르세요.':''
 frame.contentWindow.postMessage({inspect:on},'*')
}
inspect.onclick=()=>inspecting(inspect.getAttribute('aria-pressed')!=='true')
addEventListener('message',e=>{
 if(e.source!==frame.contentWindow||typeof e.data?.traceArea!=='string')return
 inspecting(false)
 const rowsWithPlace=[...document.querySelectorAll('[data-areas]')]
 const b=e.data.traceAreas.map(area=>rowsWithPlace.find(b=>JSON.parse(b.dataset.areas).includes(area))).find(Boolean)
 if(!b){hint.textContent=' 연결된 근거가 없습니다.';return}
 document.querySelector('[data-filter=""]').click()
 show('table')
 const tr=b.closest('tr'),detail=tr.querySelector('details')
 if(detail)detail.open=true
 tr.scrollIntoView({block:'center'})
 tr.animate([{background:'#fff0ae'},{background:'transparent'}],2000)
})
document.querySelectorAll('[data-areas]').forEach(b=>{let i=0;b.onclick=()=>{const areas=JSON.parse(b.dataset.areas);show('demo');frame.contentWindow.postMessage({view:null},'*');frame.contentWindow.postMessage({view:areas[i++%areas.length]},'*')}})
const operations=${JSON.stringify(operations).replaceAll('<', '\\u003c')}
// 조작 확인: 화면 밖에 같은 시연을 하나 더 열어 규칙마다 눌러 보고 결과를 추적표에 채운다.
function settle(results){
 for(const target of operations.targets){
  if(target.operation!=='확인 중')continue
  const own=operations.cases.filter(c=>c.points.includes(target.id)).map(c=>({...c,...results.find(r=>r.id===c.id)}))
  target.operation=own.some(c=>c.ok===false)?'조작 실패':own.every(c=>c.ok)?'조작 확인':'조작 미확인'
  const cell=document.querySelector('[data-operation="'+target.id+'"]')
  cell.textContent=target.operation
  const detail=document.createElement('details'),title=document.createElement('summary')
  title.textContent=own.filter(c=>c.ok).length+'/'+own.length+'건 통과'
  detail.append(title,...own.map(c=>{const p=document.createElement('p');p.textContent=(c.ok?'통과 · ':c.ok===false?'실패 · ':'미확인 · ')+c.name+(c.actual?' → '+c.actual:'');return p}))
  cell.after(detail)
 }
 const all=operations.targets,count=state=>all.filter(t=>t.operation===state).length,of=n=>n+'/'+all.length
 document.getElementById('coverage').textContent=['시연 대상 '+all.length+'개','원문 연결 '+of(all.filter(t=>t.evidence.length).length),'화면 위치 '+of(all.filter(t=>t.areas.length).length),'조작 확인 '+of(count('조작 확인')),...['조작 실패','미지원','조작 미확인'].filter(count).map(state=>state+' '+count(state))].join(' · ')
 drawEvidence()
}
if(operations.cases.length){
 const runner=document.createElement('iframe')
 runner.className='runner';runner.title='조작 확인용 시연';runner.inert=true
 runner.setAttribute('aria-hidden','true');runner.setAttribute('sandbox','allow-scripts')
 const late=setTimeout(()=>{settle([]);runner.remove()},10000)
 addEventListener('message',e=>{if(e.source!==runner.contentWindow||!Array.isArray(e.data?.operated))return;clearTimeout(late);settle(e.data.operated);runner.remove()})
 runner.onload=()=>runner.contentWindow.postMessage({operate:operations.cases},'*')
 runner.srcdoc=frame.srcdoc
 document.body.append(runner)
}
// 이 화면 근거: 지금 보이는 화면에 연결된 요구사항과 원문만 보여 준다.
const toggle=document.getElementById('evidence-toggle'),panel=document.getElementById('evidence')
let screen
function drawEvidence(){
 if(!screen)return
 const here=operations.targets.filter(t=>t.areas.some(area=>screen.areas.includes(area)))
 toggle.textContent='이 화면 근거 '+here.length
 const node=(tag,text,parent)=>{const el=document.createElement(tag);el.textContent=text;parent.append(el);return el}
 const closing=panel.contains(document.activeElement)
 panel.replaceChildren()
 const close=node('button','닫기',panel)
 close.onclick=()=>open(false)
 if(closing)close.focus()
 node('h2',screen.title,panel)
 if(!here.length)node('p','이 화면에 연결된 요구사항이 없습니다.',panel)
 for(const t of here){
  const item=node('article','',panel)
  node('b',t.id+' ',item);node('span',t.text,item);node('small',t.status+' · '+t.operation,item)
  for(const e of t.evidence)node('blockquote',e.ref+' '+e.line,item)
  if(!t.evidence.length)node('p','연결된 원문이 없습니다.',item)
 }
}
function open(on){
 panel.hidden=!on;toggle.setAttribute('aria-expanded',String(on))
 if(on)panel.querySelector('button')?.focus();else toggle.focus({preventScroll:true})
}
toggle.onclick=()=>open(panel.hidden)
panel.onkeydown=e=>{if(e.key==='Escape')open(false)}
addEventListener('message',e=>{if(e.source===frame.contentWindow&&e.data?.screen){screen=e.data.screen;drawEvidence()}})
const where=()=>frame.contentWindow.postMessage({where:true},'*')
frame.addEventListener('load',where);where()
</script></html>`;
}
