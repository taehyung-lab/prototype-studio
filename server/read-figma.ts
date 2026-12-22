import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * 피그마 링크를 로그인된 브라우저(ego-browser)로 열어 보이는 화면을 PNG로 돌려준다.
 * 피그마 토큰을 쓰지 않으므로 그 브라우저에서 열리는 파일만 읽는다. 파일은 열어 보기만 하고 아무것도 누르지 않는다.
 * 피그마는 캔버스에 그려서 글자를 꺼낼 수 없어 화면 이미지만 가져온다.
 */
export async function readFigma(raw: string) {
  const url = new URL(raw);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !['www.figma.com', 'figma.com'].includes(url.hostname) ||
    !/^\/(design|file|proto|board)\/[A-Za-z0-9]+(\/[^/]*)?$/.test(url.pathname)
  )
    throw Error();
  // 링크가 가리킨 프레임(node-id)만 유지하고 다른 질의는 버린다.
  const node = url.searchParams.get('node-id');
  const target =
    'https://www.figma.com' + url.pathname + (node ? '?node-id=' + encodeURIComponent(node) : '');
  const dir = await mkdtemp(join(tmpdir(), 'studio-figma-'));
  const path = join(dir, 'figma.png');
  try {
    const script = `
 const t=await taskSpace('피그마 화면 읽기 '+crypto.randomUUID().slice(0,8)),p=t.page('p1');
 try{
 await p.goto(${JSON.stringify(target)});
 await p.waitForSelector('canvas',{timeout:60000});
 // 캔버스가 생긴 뒤에도 프레임을 그리는 데 시간이 걸린다.
 await p.waitForTimeout(5000);
 await p.screenshot({path:${JSON.stringify(path)}});
 }finally{await t.finish({keep:[]})}
 `;
    await promisify(execFile)('ego-browser', ['nodejs', '-e', script], {
      timeout: 90000,
      maxBuffer: 4000000,
    });
    const bytes = await readFile(path);
    if (!bytes.subarray(0, 8).equals(pngSignature)) throw Error();
    return { image: 'data:image/png;base64,' + bytes.toString('base64') };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
