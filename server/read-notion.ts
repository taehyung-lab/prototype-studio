import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

export async function readNotion(raw: string, round = 1, file?: string) {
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
  // 원본 문서는 바꾸지 않는다. 본문 토글과 요청한 첨부파일의 미리보기·다운로드만 연다.
  // 데이터베이스(새 항목·필터·정렬)와 메뉴·대화상자 안의 버튼은 누르지 않는다.
  // 끝까지 읽은 뒤에도 접힌 토글이 남으면 토글 속 본문이 빠진 것이므로 본문을 돌려주지 않는다.
  // 더 펼칠 토글이 없고 끝에 닿은 채 모은 길이가 세 번 연속 같을 때 읽고, 끝내 멈추지 않으면 본문을 돌려주지 않는다.
  // Only navigate to a reconstructed Notion page. Read exactly the requested page, never the sidebar or backing page.
  const target =
    'https://app.notion.com/p/' + pathId + (url.searchParams.has('p') ? '?p=' + id + '&pm=s' : '');
  const script = `
 const t=await createTaskSpace('회의 자료 읽기 '+crypto.randomUUID().slice(0,8)),p=t.page('p1');
 try{
 await p.goto('${target}');
 const selector='[data-block-id="${uuid}"].notion-page-block:has(h1)';
 await p.waitForFunction(sel=>{const layout=document.querySelector(sel)?.closest('.layout');const text=layout?.querySelector('.notion-page-content')?.innerText.trim();return !!text&&text!=='Loading...'},selector,{timeout:16000});
 const FILEID=${JSON.stringify(file ?? '')};const blocks=new Map(), related=new Map();let title='',last=-1,stable=0,closed=0
 for(let round=0;round<80&&stable<3;round++){
  const step=await p.evaluate(([sel,fileId])=>{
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
   const links=[...content.querySelectorAll('a[href],.notion-file-block,.notion-embed-block')].flatMap(el=>{
    const parent=el.closest('[data-block-id]');
    const top=blocks.find(([key])=>parent?.closest('[data-block-id="'+key+'"]'));
    const name=el.innerText?.trim().split('\\n').find(l=>/[가-힣a-zA-Z]/.test(l));
    if(!top||!name||/^(New page|새 합의서|새 페이지|작성 예시)/.test(name))return [];
    if(el.matches('.notion-file-block'))return [{key:top[0],name,file:el.dataset.blockId}];
    if(!el.href||!/^https:\\/\\/(app\\.notion\\.com|www\\.notion\\.so|(www\\.)?figma\\.com)\\//i.test(el.href))return [];
    if(/notion\\./.test(el.hostname)&&!/[a-f0-9]{32}$/i.test(el.pathname.replaceAll('-','')))return [];
    return [{key:top[0],name,link:el.href}]
   })
   const scroller=content.closest('.notion-scroller')||document.scrollingElement;
   if(!fileId||!links.some(l=>l.file===fileId))scroller.scrollBy(0,2000);
   return {links,title:layout.querySelector('h1')?.innerText||'',blocks,opened,closed,end:scroller.scrollTop+scroller.clientHeight>=scroller.scrollHeight-5};
  },[selector,FILEID]);
  title=step.title||title;closed=step.closed;
  for(const [id,text] of step.blocks)if(!blocks.has(id)||text.length>blocks.get(id).length)blocks.set(id,text);
  for(const l of step.links)related.set(l.file||l.link,l)
  if(FILEID && step.links.some(l=>l.file===FILEID)){
    const button='.notion-file-block[data-block-id="'+FILEID+'"] [role=button]';
    const snapshot=await p.snapshot({scope:"full_page"});
    const name=step.links.find(l=>l.file===FILEID).name
    if(!snapshot||!(/\\.(pdf|docx|xlsx|html?|md|txt|png|jpe?g|webp)$/i.test(name))) throw Error('file');
    const download=p.waitForEvent('download',{timeout:18000}).catch(()=>null);
    await p.click(button+' >> nth=0');
    const dl='loc=role:button[name="Download"]';
    if(await p.waitForSelector(dl,{timeout:5000}).catch(()=>false) || (await p.snapshot()).includes('name="Download"'))await p.click(dl);
    const item=await download;
    if(!item)throw Error('download')
    const fs=await import('node:fs/promises'),os=await import('node:os'),path=await import('node:path');
    const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'studio-read-')),dest=path.join(tmp,'file');
    try{
     await item.saveAs(dest)
     if((await fs.stat(dest)).size>10000000)throw Error('size')
     console.log('STUDIO_FILE_'+(await fs.readFile(dest)).toString('base64'))
    }finally{await fs.rm(tmp,{recursive:true,force:true})}
    break
  }
  const length=[...blocks.values()].join('\\n').length;
  stable=length===last&&!step.opened&&step.end?stable+1:0;
  last=length;
  await p.waitForTimeout(500);
 }
 if(!FILEID){
 if(stable<3)throw Error('incomplete');
 if(closed)throw Error('closed toggles');
 const included=new Set(),texts=[];
 for(const [key,line] of blocks){
   const stage=line.trim().match(/^(?:\\d+[.)]\\s*)?(\\d+)차\\s*시연(?:\\s|$)/)
   if(stage&&+stage[1]>=${round} || /^\\d+[.)]\\s*임원 개발 승인/.test(line))break;
   included.add(key);texts.push(line)
 }
 const links=[...related.values()].filter(l=>included.has(l.key)&&!(/시연.*\\.html?/i.test(l.name)))
 const text=texts.filter(Boolean).join('\\n').trim();
 const body=text&&text!=='Loading...'&&text.length<=100000?title+'\\n'+text:'';
 if(body)console.log('STUDIO_TEXT_'+Buffer.from(JSON.stringify({body,links})).toString('base64'));}
 }finally{await t.finish({keep:[]})}
 `;
  const { stdout, stderr } = await promisify(execFile)('ego-browser', ['nodejs', '-e', script], {
    timeout: 90000,
    maxBuffer: 16000000,
  });
  if (file) {
    const bytes = (stdout + stderr).match(/STUDIO_FILE_([A-Za-z0-9+/=]+)/)?.[1];
    if (!bytes) throw Error();
    return { bytes };
  }
  const data = (stdout + stderr).match(/STUDIO_TEXT_([A-Za-z0-9+/=]+)/)?.[1];
  if (!data) throw Error();
  return JSON.parse(Buffer.from(data, 'base64').toString('utf8')) as {
    body: string;
    links: unknown[];
  };
}
