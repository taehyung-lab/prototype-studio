import type { Meeting } from './meeting';
import { escapeText, prototypeHtml } from './prototype';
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
  const groups = decisionGroups(rows);
  const row = (r: TrackingRow) =>
    `<tr data-status="${escapeText(r.status)}" id="row-${escapeText(r.id)}">
<th scope="row">${escapeText(r.id)}</th><td>${escapeText(r.session || '-')}</td>
<td>${escapeText(r.text)} ${escapeText(reasons(r))}${r.inAgreementDoc ? ' <span class="tag doc">합의서 확인</span>' : ''}${r.shown ? '' : ' <span class="tag off">시연 제외</span>'}
${r.hasRefs ? `<details><summary>${r.evidence.length ? '근거 ' + r.evidence.length + '줄' : '근거 확인 안 됨'}</summary>${r.evidence.map((e) => `<p><b>${escapeText(e.ref)}</b> ${escapeText(e.line)}</p>`).join('')}</details>` : ''}</td>
<td><span class="status">${escapeText(r.status)}</span></td><td>${escapeText(r.owner || '-')}</td>
${hasPlan ? `<td>${r.plan ? escapeText(r.plan.state) + (r.plan.note ? '<small>' + escapeText(r.plan.note) + '</small>' : '') : '-'}</td>` : ''}
<td>${r.areas.length ? `<button type="button" data-areas="${escapeText(JSON.stringify(r.areas))}">화면 ${r.areas.length}곳</button>` : r.shown ? '연결된 화면 없음' : '-'}</td></tr>`;
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none'; base-uri 'none'"><title>${escapeText(v.notes.title)} 합의 시연본 v${n}</title>
<style>*{box-sizing:border-box}body{margin:0;font:15px/1.6 "Helvetica Neue","Apple SD Gothic Neo",sans-serif;color:#1b1b1b;background:#f6f5f2}header{padding:20px 28px 0;background:#fff;border-bottom:1px solid #ddd}h1{margin:0;font-size:22px}header p{margin:4px 0 12px;color:#555}nav button,.filters button{font:inherit;border:1px solid #bbb;background:#fff;padding:6px 14px;cursor:pointer}nav button[aria-selected=true],.filters button[aria-pressed=true]{background:#613c2c;border-color:#613c2c;color:#fff}nav{display:flex;gap:4px}main>section{padding:20px 28px}iframe{width:100%;height:78vh;border:1px solid #ccc;background:#fff}.filters{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}table{width:100%;border-collapse:collapse;background:#fff}th,td{border-bottom:1px solid #e3e3e3;padding:8px;text-align:left;vertical-align:top}thead th{background:#efece6;position:sticky;top:0}.status{white-space:nowrap;font-weight:600}tr[data-status="합의"] .status{color:#245c2f}tr[data-status="방향만 합의"] .status{color:#1f4f8a}tr[data-status="미확정"] .status{color:#a33a1d}.tag{font-size:12px;border:1px solid #999;padding:0 5px;margin-left:4px;white-space:nowrap}.tag.doc{border-color:#245c2f;color:#245c2f}.tag.off{color:#777}details{font-size:13px;color:#444}details p{margin:2px 0}small{display:block;color:#666}td button{font:inherit;cursor:pointer}.group{background:#fff;padding:12px 16px;margin-bottom:12px;border:1px solid #e3e3e3}.group h2{font-size:17px;margin:0 0 6px}[hidden]{display:none!important}</style>
<header><h1>${escapeText(v.notes.title)}</h1><p>${escapeText(v.notes.date)} · ${round ? round + '차 시연 · ' : ''}v${n}${v.createdAt ? ' · ' + escapeText(v.createdAt.slice(0, 16).replace('T', ' ')) + ' 생성' : ''} · 항목 ${rows.length}개 · ${counts.map((c) => escapeText(c.state) + ' ' + c.count).join(' · ')}</p>
<nav role="tablist"><button role="tab" aria-selected="true" data-tab="demo">시연 화면</button><button role="tab" aria-selected="false" data-tab="table">합의 추적표</button><button role="tab" aria-selected="false" data-tab="decisions">결정 필요 ${groups.reduce((n, g) => n + g.items.length, 0)}</button></nav></header>
<main><section id="demo" role="tabpanel" aria-label="시연 화면"><button id="inspect" aria-pressed="false">화면에서 근거 찾기</button><span id="hint" role="status"></span><iframe title="시연" sandbox="allow-scripts" srcdoc="${escapeText(prototypeHtml(v, 'view'))}"></iframe></section>
<section id="table" role="tabpanel" aria-label="합의 추적표" hidden><div class="filters"><button type="button" aria-pressed="true" data-filter="">전체 ${rows.length}</button>${counts.map((c) => `<button type="button" aria-pressed="false" data-filter="${escapeText(c.state)}">${escapeText(c.state)} ${c.count}</button>`).join('')}</div>
<table><thead><tr><th>키</th><th>회차</th><th>항목</th><th>상태</th><th>다음 담당</th>${hasPlan ? '<th>개발 기획</th>' : ''}<th>시연 위치</th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table></section>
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
 const b=[...document.querySelectorAll('[data-areas]')].find(b=>JSON.parse(b.dataset.areas).includes(e.data.traceArea))
 if(!b){hint.textContent=' 연결된 근거가 없습니다.';return}
 document.querySelector('[data-filter=""]').click()
 show('table')
 const tr=b.closest('tr'),detail=tr.querySelector('details')
 if(detail)detail.open=true
 tr.scrollIntoView({block:'center'})
 tr.animate([{background:'#fff0ae'},{background:'transparent'}],2000)
})
document.querySelectorAll('[data-areas]').forEach(b=>{let i=0;b.onclick=()=>{const areas=JSON.parse(b.dataset.areas);show('demo');frame.contentWindow.postMessage({view:null},'*');frame.contentWindow.postMessage({view:areas[i++%areas.length]},'*')}})
</script></html>`;
}
