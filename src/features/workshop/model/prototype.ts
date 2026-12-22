import { inDemo } from './requirements';
import { layoutHtml } from './layout-html';
import { designedHtml } from './designed-screen';
import { bridgeScript, type Bridge } from './annotation-bridge';
import type { Version } from './meeting';
export function escapeText(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
const style = `
*{box-sizing:border-box}body{font:16px/1.6 "Helvetica Neue","Apple SD Gothic Neo",sans-serif;margin:0;padding:clamp(16px,4vw,44px);color:#161616;background:white;overflow-wrap:anywhere}main{max-width:820px;margin:auto}h1{font-size:24px;margin:0 0 28px}label,.bar{display:flex;gap:12px;align-items:center;border-top:1px solid #ddd;padding:18px 0;cursor:pointer}label b{margin-left:auto}input{accent-color:#613c2c;width:18px;height:18px}input[type=email]{width:100%;height:48px;padding:10px}button,input{font:inherit}button{background:#613c2c;color:white;border:0;padding:10px 16px;cursor:pointer}button:disabled{opacity:.45}.bar{flex-wrap:wrap;justify-content:space-between}output{display:flex;gap:12px;flex-wrap:wrap}strong{color:#613c2c}dialog{border:1px solid #aaa;padding:24px}dialog::backdrop{background:#0005}.focus,[data-pick] [data-area]:hover{outline:2px solid #613c2c;outline-offset:3px;background:#F7F7F8}[data-pick] *{cursor:crosshair}small{color:#555}
`;
export function prototypeHtml(v: Version, bridge: Bridge = 'none') {
  if (v.layout) return layoutHtml(v.layout, bridge);
  if (v.design) return designedHtml(v.design, bridge);
  const points = v.notes.points.filter(inDemo);
  const refund = v.kind === 'refund';
  const signup = v.kind === 'signup';
  const items = refund
    ? [30000, 50000, 12000]
        .map(
          (amount, i) =>
            '<label id="refund-row-' +
            (i + 1) +
            '" data-area="신청 ' +
            (i + 1) +
            '"><input id="refund-select-' +
            (i + 1) +
            '" type="checkbox" aria-label="신청 ' +
            (i + 1) +
            '" value="' +
            amount +
            '" ' +
            (i < 2 ? 'checked' : '') +
            '>신청 ' +
            (i + 1) +
            '<b id="refund-amount-' +
            (i + 1) +
            '">' +
            amount.toLocaleString('ko-KR') +
            '원</b></label>'
        )
        .join('')
    : signup
      ? '<label id="signup-email" data-area="이메일">이메일<input id="signup-address" required type="email" placeholder="name@example.com"></label><label id="signup-policy" data-area="약관"><input id="signup-agree" type="checkbox" required>이용 약관에 동의합니다.</label>'
      : points
          .map(
            (p, i) =>
              '<label id="requirement-' +
              escapeText(p.id) +
              '" data-area="요구사항 ' +
              (i + 1) +
              '"><input id="check-' +
              escapeText(p.id) +
              '" type="checkbox">' +
              escapeText(p.text) +
              '</label>'
          )
          .join('');
  const action = refund ? '일괄 승인' : signup ? '가입하기' : '점검 결과';
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; ${bridge === 'annotate' ? 'img-src data:;' : ''} form-action 'none'; base-uri 'none'"><title>${escapeText(v.notes.title)}</title>
 <style>${style}</style><main><small id="demo-notice">시연용 예시 · 실제 처리 없음</small><h1 id="screen-title">${escapeText(v.notes.title)}</h1>
 <form>${items}<div id="action-bar" class="bar" data-area="결과"><output id="selection-summary"></output><button id="${refund ? 'refund-approve-button' : signup ? 'signup-submit' : 'check-result'}" type="button" data-area="${action}">${action}</button></div></form>
 <dialog id="confirmation"><h2 id="confirmation-title">${action}</h2><p id="confirmation-text"></p><button id="confirmation-close" type="button">닫기</button></dialog></main>
 <script>
 const form=document.querySelector('form'),out=document.querySelector('output'),modal=document.querySelector('dialog')
 function render(){
 const rows=[...form.querySelectorAll(':checked')]
 const total=rows.reduce((sum,row)=>sum+Number(row.value),0).toLocaleString('ko-KR')+'원'
 const count=rows.length+'건 선택'
 out.textContent=${signup ? "''" : 'count'}
 if(${refund && v.live}){const b=document.createElement('strong');b.id="refund-total";b.textContent=total;out.append(b)}
 form.querySelector('button').disabled=!${signup}&&!rows.length
 modal.querySelector('p').textContent=${refund ? "count+' · '+total" : signup ? "'가입 절차를 확인했습니다.'" : "rows.length+' / '+form.querySelectorAll('input').length+'건 확인'"}
 }
 form.onchange=render
 function confirmSelection(){if(form.reportValidity()){render();modal.showModal()}}
 form.querySelector('button').onclick=confirmSelection
 form.onkeydown=e=>{if(e.key==='Enter'&&e.target.type==='email'){e.preventDefault();confirmSelection()}}
 modal.querySelector('button').onclick=()=>modal.close()
 render()
 ${bridgeScript(bridge)}
 </script></html>`;
}
