import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

export async function readNotion(raw: string) {
  const url = new URL(raw);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !['app.notion.com', 'www.notion.so', 'notion.so', 'www.notion.com'].includes(url.hostname)
  )
    throw Error();
  const id = (url.searchParams.get('p') ?? url.pathname.split('/').pop() ?? '')
    .replaceAll('-', '')
    .match(/[a-f0-9]{32}$/i)?.[0]
    ?.toLowerCase();
  if (!id) throw Error();
  const uuid = id.replace(/^(.{8})(.{4})(.{4})(.{4})(.+)$/, '$1-$2-$3-$4-$5');
  const pathId = url.pathname.replaceAll('-', '').match(/[a-f0-9]{32}$/i)?.[0];
  if (!pathId) throw Error();
  // 노션은 접힌 토글 본문과 화면 밖 블록을 그리지 않고, 긴 페이지는 지나간 블록을 지운다.
  // 그래서 끝까지 스크롤하는 동안 본문 맨 위 단계의 블록을 처음 보인 순서(문서 순서)대로 모은다.
  // 원본 문서는 바꾸지 않는다: 누르는 것은 토글·토글 제목 블록의 '펼치기(Open)' 버튼뿐이다.
  // 데이터베이스(새 항목·필터·정렬)와 메뉴·대화상자 안의 버튼은 누르지 않는다.
  // 끝까지 읽은 뒤에도 접힌 토글이 남으면 토글 속 본문이 빠진 것이므로 본문을 돌려주지 않는다.
  // 더 펼칠 토글이 없고 끝에 닿은 채 모은 길이가 세 번 연속 같을 때 읽고, 끝내 멈추지 않으면 본문을 돌려주지 않는다.
  // Only navigate to a reconstructed Notion page. Read exactly the requested page, never the sidebar or backing page.
  const target =
    'https://app.notion.com/p/' + pathId + (url.searchParams.has('p') ? '?p=' + id + '&pm=s' : '');
  const script = `
 const t=await taskSpace('회의 자료 읽기 '+crypto.randomUUID().slice(0,8)),p=t.page('p1');
 try{
 await p.goto('${target}');
 const selector='[data-block-id="${uuid}"].notion-page-block:has(h1)';
 await p.waitForFunction(sel=>{const layout=document.querySelector(sel)?.closest('.layout');const text=layout?.querySelector('.notion-page-content')?.innerText.trim();return !!text&&text!=='Loading...'},selector,{timeout:16000});
 const blocks=new Map();let title='',last=-1,stable=0,closed=0
 for(let round=0;round<80&&stable<3;round++){
  const step=await p.evaluate(sel=>{
   const layout=document.querySelector(sel).closest('.layout');
   const content=layout.querySelector('.notion-page-content');
   let opened=0;
   for(const button of content.querySelectorAll('[role=button][aria-expanded=false]')){
    const block=button.closest('[data-block-id]');
    if(!['Open','열기'].includes(button.getAttribute('aria-label')||''))continue;
    if(!block||!/notion-(toggle|header|sub_header|sub_sub_header|header_4)-block/.test(block.className))continue;
    if(button.closest('.notion-collection_view-block,.notion-collection_view_page-block,[role=dialog],[role=menu]'))continue;
    button.click();opened++;
   }
   // 아직 접힌 토글: 토글 블록의 첫 펼침 버튼이 닫혀 있다. 화면 언어가 달라 '펼치기' 이름을 못 알아본 경우도 여기서 드러난다.
   const closed=[...content.querySelectorAll('[data-block-id]')].filter(block=>/notion-(toggle|header|sub_header|sub_sub_header|header_4)-block/.test(block.className)&&!block.closest('.notion-collection_view-block,.notion-collection_view_page-block')&&block.querySelector('[role=button][aria-expanded]')?.getAttribute('aria-expanded')==='false').length;
   const blocks=[...content.querySelectorAll('[data-block-id]')].filter(el=>!content.contains(el.parentElement.closest('[data-block-id]'))).map(el=>[el.dataset.blockId,el.innerText.trim()]);
   const scroller=content.closest('.notion-scroller')||document.scrollingElement;
   scroller.scrollBy(0,2000);
   return {title:layout.querySelector('h1')?.innerText||'',blocks,opened,closed,end:scroller.scrollTop+scroller.clientHeight>=scroller.scrollHeight-5};
  },selector);
  title=step.title||title;closed=step.closed;
  for(const [id,text] of step.blocks)if(!blocks.has(id)||text.length>blocks.get(id).length)blocks.set(id,text);
  const length=[...blocks.values()].join('\\n').length;
  stable=length===last&&!step.opened&&step.end?stable+1:0;
  last=length;
  await p.waitForTimeout(500);
 }
 if(stable<3)throw Error('incomplete');
 if(closed)throw Error('closed toggles');
 const text=[...blocks.values()].filter(Boolean).join('\\n').trim();
 const body=text&&text!=='Loading...'&&text.length<=100000?title+'\\n'+text:'';
 if(body)console.log('STUDIO_TEXT_'+Buffer.from(body).toString('base64'));
 }finally{await t.finish({keep:[]})}
 `;
  const { stdout, stderr } = await promisify(execFile)('ego-browser', ['nodejs', '-e', script], {
    timeout: 90000,
    maxBuffer: 4000000,
  });
  const data = (stdout + stderr).match(/STUDIO_TEXT_([A-Za-z0-9+/=]+)/)?.[1];
  if (!data) throw Error();
  return { body: Buffer.from(data, 'base64').toString('utf8') };
}
