import { bridgeScript, type Bridge } from './annotation-bridge';
import type { Layout } from './ai-schema';
import { drawWork, slotAttributes, workScript, workStyle } from './work-screen';

// Inert template parsing. Reject unexpected nodes and attributes before serializing.
const tags = new Set(
  'section div header footer nav aside article h1 h2 h3 h4 p span small strong b em hr br ul ol li dl dt dd table thead tbody tfoot tr th td label input select option textarea button output fieldset legend progress details summary'.split(
    ' '
  )
);
const attrs = new Set([
  ...'class id type value min max step for disabled required placeholder checked selected colspan rowspan aria-label data-screen data-common data-go data-if data-else data-bind data-point data-set data-show'.split(
    ' '
  ),
  ...slotAttributes,
]);
const key = /^[a-zA-Z0-9_-]{1,64}$/;
export function layoutHtml(layout: Layout, bridge: Bridge) {
  const t = new DOMParser().parseFromString('', 'text/html').createElement('template');
  t.innerHTML = layout.html;
  const root = t.content;
  const ids = new Set<string>();
  const screens = new Set<string>();
  const reject = () => {
    throw Error(
      'AI 화면에 허용하지 않는 코드나 연결이 끊긴 버튼이 있습니다. 화면 구성을 간단히 설명해 다시 생성하세요.'
    );
  };
  if (/[<>@\\]|url\s*\(|image-set\s*\(/i.test(layout.css)) reject();
  // 화면(section) 앞에 모든 화면에서 함께 보이는 공통 메뉴를 하나 둘 수 있다.
  const common = root.querySelector<HTMLElement>('[data-common]');
  if (common && (!common.matches('header') || common !== root.firstElementChild)) reject();
  if (root.querySelectorAll('[data-common]').length > 1) reject();
  for (const child of root.children)
    if (child !== common && !child.matches('section[data-screen]')) reject();
  const nodes = Array.from(root.querySelectorAll<HTMLElement>('*'));
  const operable = 'button[data-go],button[data-set],input,select,[data-list]';
  if (nodes.length > 1500 || !root.querySelector(operable)) reject();
  for (const el of nodes) {
    if (!tags.has(el.localName) || el.namespaceURI !== 'http://www.w3.org/1999/xhtml') reject();
    for (const attr of el.attributes) if (!attrs.has(attr.name)) reject();
    if (el.id) {
      if (!key.test(el.id) || ids.has(el.id)) reject();
      ids.add(el.id);
    }
    if (el.hasAttribute('data-screen')) {
      const name = el.dataset.screen!;
      if (!key.test(name) || screens.has(name) || el.parentElement) reject();
      el.hidden = screens.size > 0;
      screens.add(name);
    }
    if (
      el.matches('input') &&
      !['text', 'number', 'date', 'checkbox', 'email', 'radio', 'range'].includes(
        (el as HTMLInputElement).type
      )
    )
      reject();
  }
  if (!screens.size) reject();
  const reachable = new Set([Array.from(screens)[0]!]);
  const follow = (part: Element) => {
    for (const b of part.querySelectorAll<HTMLElement>('button')) {
      const { go, else: other, if: condition, set } = b.dataset;
      if (!go && !set) reject();
      if (go) reachable.add(go);
      if (other) reachable.add(other);
      if (condition && (!go || !other || !ids.has(condition))) reject();
      if (set && !/^[\w-]+=[^=]+$/.test(set)) reject();
    }
  };
  if (common) follow(common);
  for (const name of reachable) {
    const section = Array.from(root.children).find((s) => s.getAttribute('data-screen') === name);
    if (!section) reject();
    follow(section!);
    // 목록을 고르거나 등록하면 앱이 상세와 목록 화면으로 옮긴다.
    for (const slot of section!.querySelectorAll<HTMLElement>('[data-list],[data-register]')) {
      const id = slot.dataset.list ?? slot.dataset.register;
      for (const next of root.querySelectorAll(`[data-list="${id}"],[data-detail="${id}"]`)) {
        const screen = next.closest<HTMLElement>('[data-screen]');
        if (screen) reachable.add(screen.dataset.screen!);
      }
    }
  }
  if (reachable.size !== screens.size) reject();
  if (root.querySelector(':is([data-list],[data-register],[data-detail]):not([data-screen] *)'))
    reject();
  nodes.forEach((el, i) => {
    if (!el.matches('input,textarea,button,select,output,[data-bind],[data-point],[id]')) return;
    if (!el.id) {
      let id = 'element-' + i;
      while (ids.has(id)) id += 'x';
      el.id = id;
      ids.add(id);
    }
    const label =
      el.getAttribute('aria-label') || el.closest('label')?.textContent || el.textContent || el.id;
    el.dataset.area = el.id + ' · ' + label.trim().slice(0, 48);
    if (el.matches('[data-bind]')) {
      el.dataset.mask = '•••';
      if (!ids.has(el.dataset.bind!)) reject();
    }
  });
  drawWork(root, layout.work);
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'"><title>시연</title>
<style>*{box-sizing:border-box}body{margin:0;padding:20px;font:16px/1.6 system-ui,sans-serif;overflow-wrap:anywhere}input,select,button,textarea{font:inherit;max-width:100%}button{cursor:pointer}${common || layout.work ? workStyle : ''}${layout.css}
[hidden]{display:none!important}.focus,[data-pick] [data-area]:hover{outline:2px solid #a95735}</style>
<main>${t.innerHTML}</main>
<script>
(()=>{
const main=document.querySelector('main'),states=new Map()
function update(){
 main.querySelectorAll('[data-bind]').forEach(el=>{
 const field=document.getElementById(el.dataset.bind)
 el.textContent=field?.type==='checkbox'?(field.checked?'선택':'미선택'):field?.value||''
 })
 main.querySelectorAll('[data-show]').forEach(el=>{const [key,value]=el.dataset.show.split('=');el.hidden=states.get(key)!==value})
}
function show(name){
 for(const s of main.querySelectorAll(':scope>[data-screen]'))s.hidden=s.dataset.screen!==name
 scrollTo(0,0)
 dispatchEvent(new Event('resize'))
}
// 공통 메뉴에서 지금 보고 있는 화면을 표시한다. 근거 보기처럼 바깥에서 화면을 바꿔도 따라간다.
const menu=[...main.querySelectorAll('[data-common] button[data-go]')]
function mark(){
 const now=main.querySelector(':scope>[data-screen]:not([hidden])')?.dataset.screen
 for(const b of menu)b.dataset.go===now?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current')
}
if(menu.length){new MutationObserver(mark).observe(main,{subtree:true,attributeFilter:['hidden']});mark()}
main.oninput=update
main.onclick=e=>{
 const b=e.target.closest('button')
 if(!b)return
 const section=b.closest('[data-screen]')
 if(b.dataset.go){
  for(const control of section?.querySelectorAll('input,textarea,select')??[]){
   if(control.willValidate&&control.getClientRects().length&&!control.closest('[hidden]')&&!control.reportValidity())return
  }
 }
 const condition=document.getElementById(b.dataset.if||'')
 const passed=!condition||condition.checked
 const target=passed?b.dataset.go:b.dataset.else
 if(passed&&b.dataset.set)states.set(...b.dataset.set.split('='))
 update()
 if(target)show(target)
 else dispatchEvent(new Event('resize'))
}
update()
${layout.work ? workScript(layout.work) : ''}
})()
;${bridgeScript(bridge)}
</script></html>`;
}
