import type { Version } from './meeting';
export function escapeText(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
const style = `
*{box-sizing:border-box}body{font:16px/1.6 "Helvetica Neue","Apple SD Gothic Neo",sans-serif;margin:0;padding:clamp(16px,4vw,44px);color:#161616;background:white;overflow-wrap:anywhere}main{max-width:820px;margin:auto}h1{font-size:24px;margin:0 0 28px}label,.bar{display:flex;gap:12px;align-items:center;border-top:1px solid #ddd;padding:18px 0;cursor:pointer}label b{margin-left:auto}input{accent-color:#002FA7;width:18px;height:18px}input[type=email]{width:100%;height:48px;padding:10px}button,input{font:inherit}button{background:#002FA7;color:white;border:0;padding:10px 16px;cursor:pointer}button:disabled{opacity:.45}.bar{flex-wrap:wrap;justify-content:space-between}output{display:flex;gap:12px;flex-wrap:wrap}strong{color:#002FA7}dialog{border:1px solid #aaa;padding:24px}dialog::backdrop{background:#0005}.focus,[data-pick] [data-area]:hover{outline:2px solid #002FA7;outline-offset:3px;background:#F7F7F8}[data-pick] *{cursor:crosshair}small{color:#555}
`;
export function prototypeHtml(v: Version, interactive = false) {
  const points = v.notes.points;
  const refund = v.kind === 'refund';
  const signup = v.kind === 'signup';
  const items = refund
    ? [30000, 50000, 12000]
        .map(
          (amount, i) =>
            '<label data-area="신청 ' +
            (i + 1) +
            '"><input type="checkbox" aria-label="신청 ' +
            (i + 1) +
            '" value="' +
            amount +
            '" ' +
            (i < 2 ? 'checked' : '') +
            '>신청 ' +
            (i + 1) +
            '<b>' +
            amount.toLocaleString('ko-KR') +
            '원</b></label>'
        )
        .join('')
    : signup
      ? '<label data-area="이메일">이메일<input required type="email" placeholder="name@example.com"></label><label data-area="약관"><input type="checkbox" required>이용 약관에 동의합니다.</label>'
      : points
          .map(
            (p, i) =>
              '<label data-area="요구사항 ' +
              (i + 1) +
              '"><input type="checkbox">' +
              escapeText(p.text) +
              '</label>'
          )
          .join('');
  const action = refund ? '일괄 승인' : signup ? '가입하기' : '점검 결과';
  const bridge = interactive
    ? `
 let pick=false
 addEventListener('message',e=>{
 if(e.source!==parent)return
 pick=!!e.data.pick
 document.body.toggleAttribute('data-pick',pick)
 document.querySelectorAll('[data-area]').forEach(el=>el.classList.toggle('focus',el.dataset.area===e.data.area))
 })
 document.addEventListener('click',e=>{
 if(!pick)return
 e.preventDefault()
 e.stopPropagation()
 const target=e.target.closest('[data-area]')
 if(target)parent.postMessage({area:target.dataset.area},'*')
 },true)
 `
    : '';
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none'; base-uri 'none'"><title>${escapeText(v.notes.title)}</title>
 <style>${style}</style><main><small>시연용 예시 · 실제 처리 없음</small><h1>${escapeText(v.notes.title)}</h1>
 <form>${items}<div class="bar" data-area="결과"><output></output><button type="button" data-area="${action}">${action}</button></div></form>
 <dialog><h2>${action}</h2><p></p><button type="button">닫기</button></dialog></main>
 <script>
 const form=document.querySelector('form'),out=document.querySelector('output'),modal=document.querySelector('dialog')
 function render(){
 const rows=[...form.querySelectorAll(':checked')]
 const total=rows.reduce((sum,row)=>sum+Number(row.value),0).toLocaleString('ko-KR')+'원'
 const count=rows.length+'건 선택'
 out.textContent=${signup ? "''" : 'count'}
 if(${refund && v.live}){const b=document.createElement('strong');b.textContent=total;out.append(b)}
 form.querySelector('button').disabled=!${signup}&&!rows.length
 modal.querySelector('p').textContent=${refund ? "count+' · '+total" : signup ? "'가입 절차를 확인했습니다.'" : "rows.length+' / '+form.querySelectorAll('input').length+'건 확인'"}
 }
 form.onchange=render
 function confirmSelection(){if(form.reportValidity()){render();modal.showModal()}}
 form.querySelector('button').onclick=confirmSelection
 form.onkeydown=e=>{if(e.key==='Enter'&&e.target.type==='email'){e.preventDefault();confirmSelection()}}
 modal.querySelector('button').onclick=()=>modal.close()
 render()
 ${bridge}
 </script></html>`;
}
