import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

/**
 * 로그인된 브라우저에서 실행할 읽기 코드. round는 시작 폴더에서 몇 차 시연 앞까지 읽을지다.
 * child(폴더에서 찾은 하위 문서)는 구획으로 자르지 않는다. 회의록 속 '1차 시연'은 폴더 구획이 아니다.
 */
export function notionScript(raw: string, round = 1, file = '', child = false) {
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
  // 단 나누기와 토글은 안의 블록까지 나누어 모아, 그 안에 있는 시연 구획에서도 멈출 수 있게 한다.
  // 원본 문서는 바꾸지 않는다. 본문 토글과 요청한 첨부파일의 미리보기·다운로드만 연다.
  // 데이터베이스(새 항목·필터·정렬)와 메뉴·대화상자 안의 버튼은 누르지 않는다.
  // 끝까지 읽은 뒤에도 접힌 토글이 남으면 토글 속 본문이 빠진 것이므로 본문을 돌려주지 않는다.
  // 더 펼칠 토글이 없고 끝에 닿은 채 모은 길이가 세 번 연속 같을 때 읽고, 끝내 멈추지 않으면 본문을 돌려주지 않는다.
  // Only navigate to a reconstructed Notion page. Read exactly the requested page, never the sidebar or backing page.
  const target =
    'https://app.notion.com/p/' + pathId + (url.searchParams.has('p') ? '?p=' + id + '&pm=s' : '');
  return `
 const t=await createTaskSpace('회의 자료 읽기 '+crypto.randomUUID().slice(0,8)),p=t.page('p1');
 try{
 await p.goto('${target}');
 const selector='[data-block-id="${uuid}"].notion-page-block:has(h1)';
 await p.waitForFunction(sel=>{const layout=document.querySelector(sel)?.closest('.layout');const text=layout?.querySelector('.notion-page-content')?.innerText.trim();return !!text&&text!=='Loading...'},selector,{timeout:16000});
 const FILEID=${JSON.stringify(file ?? '')};const blocks=new Map(), order=[], related=new Map(), pictures=new Map();let title='',last=-1,stable=0,closed=0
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
   const columns='.notion-column_list-block,.notion-column-block',opens='.notion-toggle-block,.notion-header-block,.notion-sub_header-block,.notion-sub_sub_header-block,.notion-header_4-block';
   const inside=el=>[...el.querySelectorAll('[data-block-id]')].filter(x=>x.parentElement.closest('[data-block-id]')===el);
   const read=el=>{
    if(!el.matches(columns+','+opens))return [[el.dataset.blockId,el.innerText.trim()]];
    const children=inside(el);
    const own=children.reduce((text,x)=>text.replace(x.innerText,()=>''),el.innerText).trim();
    return [...(el.matches(columns)?[]:[[el.dataset.blockId,own]]),...children.flatMap(read)]
   };
   const blocks=[...content.querySelectorAll('[data-block-id]')].filter(el=>!content.contains(el.parentElement.closest('[data-block-id]'))).flatMap(read);
   const holder=el=>{
    let parent=el.closest('[data-block-id]');
    while(parent&&!blocks.some(([key])=>key===parent.dataset.blockId))parent=parent.parentElement?.closest('[data-block-id]');
    return parent&&[parent.dataset.blockId]
   };
   const pictures=[...content.querySelectorAll('.notion-image-block')].map(el=>[el.dataset.blockId,holder(el)?.[0]]);
   const links=[...content.querySelectorAll('a[href],.notion-file-block,.notion-embed-block')].flatMap(el=>{
    const top=holder(el);
    const name=el.innerText?.trim().split('\\n').find(l=>/[가-힣a-zA-Z]/.test(l));
    if(!top||!name||/^(New page|새 합의서|새 페이지|작성 예시)/.test(name))return [];
    if(el.matches('.notion-file-block'))return [{key:top[0],name,file:el.dataset.blockId}];
    if(!el.href||!/^https:\\/\\/(app\\.notion\\.com|www\\.notion\\.so|(www\\.)?figma\\.com)\\//i.test(el.href))return [];
    if(/notion\\./.test(el.hostname)&&!/[a-f0-9]{32}$/i.test(el.pathname.replaceAll('-','')))return [];
    return [{key:top[0],name,link:el.href}]
   })
   const scroller=content.closest('.notion-scroller')||document.scrollingElement;
   if(!fileId||!links.some(l=>l.file===fileId))scroller.scrollBy(0,2000);
   return {links,pictures,title:layout.querySelector('h1')?.innerText||'',blocks,opened,closed,end:scroller.scrollTop+scroller.clientHeight>=scroller.scrollHeight-5};
  },[selector,FILEID]);
  title=step.title||title;closed=step.closed;
  // 나중에 펼쳐지거나 그려진 블록은 화면에서 바로 앞에 있던 블록 뒤에 끼워 문서 순서를 지킨다.
  let before=-1;
  for(const [id,text] of step.blocks){
   if(!blocks.has(id)){if(before<0){const next=step.blocks.map(b=>order.indexOf(b[0])).find(i=>i>=0);before=(next??order.length)-1}order.splice(before+1,0,id)}
   before=order.indexOf(id);
   if(text.length>(blocks.get(id)??'').length||!blocks.has(id))blocks.set(id,text)
  }
  // 같은 링크가 여러 구획에 있을 수 있어 나온 블록마다 따로 모으고, 읽을 범위를 정한 뒤에 중복을 없앤다.
  for(const l of step.links)related.set(l.key+' '+(l.file||l.link),l)
  for(const [id,key] of step.pictures)if(key)pictures.set(id,key);
  if(FILEID && step.links.some(l=>l.file===FILEID)){
    const button='.notion-file-block[data-block-id="'+FILEID+'"] [role=button]';
    const snapshot=await p.snapshot({scope:"full_page"});
    const name=step.links.find(l=>l.file===FILEID).name
    if(!snapshot||!(/\\.(pdf|docx|xlsx|html?|json|md|txt|png|jpe?g|webp)$/i.test(name))) throw Error('file');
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
 const included=new Set(),texts=[],excluded=[];
 // 구획 제목은 첫 줄 전체로 본다. 앞부분만 보면 '1차 시연 때 …' 같은 결정 문장에서 멈춰 뒤 내용을 잃는다.
 const heading=/^(?:\\d+[.)]\\s*)?(?:(\\d+)차\\s*시연|임원\\s*개발\\s*승인)(?:\\s*(?:및|회의록?|자료|준비|결과|일정|피드백|단계|요청|신청|완료))*(?:\\s*[(:：–-].*)?$/;
 const sentence=/(?:[.。]|다|함|됨|세요)$/;
 for(const key of order){
   const line=blocks.get(key),first=line.split('\\n')[0].trim(),stage=first.match(heading);
   if(${!child}&&stage&&!sentence.test(first)&&(!stage[1]||+stage[1]>=${round})){excluded.push(first);break}
   included.add(key);texts.push(line)
 }
 const found=new Set();
 const links=[...related.values()].filter(l=>{
  const target=l.file||l.link;
  if(!included.has(l.key)||/시연.*\\.html?/i.test(l.name)||found.has(target))return false;
  found.add(target);return true
 });
 const text=texts.filter(Boolean).join('\\n').trim();
 const body=text&&text!=='Loading...'&&text.length<=100000?title+'\\n'+text:'';
 if(body)console.log('STUDIO_TEXT_'+Buffer.from(JSON.stringify({body,links,excluded,pictures:[...pictures.values()].filter(key=>included.has(key)).length})).toString('base64'));}
 }finally{await t.finish({keep:[]})}
 `;
}

export async function readNotion(raw: string, round = 1, file?: string, child = false) {
  const script = notionScript(raw, round, file, child);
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
    excluded: string[];
    pictures: number;
  };
}
