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
  // Only navigate to a reconstructed Notion page. Read exactly the requested page, never the sidebar or backing page.
  const target =
    'https://app.notion.com/p/' + pathId + (url.searchParams.has('p') ? '?p=' + id + '&pm=s' : '');
  const script = `
 const t=await taskSpace('회의 자료 읽기 '+crypto.randomUUID().slice(0,8)),p=t.page('p1');
 try{
 await p.goto('${target}');
 const selector='[data-block-id="${uuid}"].notion-page-block:has(h1)';
 await p.waitForFunction(sel=>{const layout=document.querySelector(sel)?.closest('.layout');const text=layout?.querySelector('.notion-page-content')?.innerText.trim();return !!text&&text!=='Loading...'},selector,{timeout:16000});
 const body=await p.evaluate(sel=>{
 const layout=document.querySelector(sel).closest('.layout');
 const text=layout.querySelector('.notion-page-content').innerText.trim();
 if(!text||text==='Loading...'||text.length>100000)return '';
 return (layout.querySelector('h1')?.innerText||'')+'\\n'+text;
 },selector);
 if(body)console.log('STUDIO_TEXT_'+Buffer.from(body).toString('base64'));
 }finally{await t.finish({keep:[]})}
 `;
  const { stdout, stderr } = await promisify(execFile)('ego-browser', ['nodejs', '-e', script], {
    timeout: 45000,
    maxBuffer: 1500000,
  });
  const data = (stdout + stderr).match(/STUDIO_TEXT_([A-Za-z0-9+/=]+)/)?.[1];
  if (!data) throw Error();
  return { body: Buffer.from(data, 'base64').toString('utf8') };
}
