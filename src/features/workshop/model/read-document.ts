import { unzipSync } from 'fflate';
import type { Source } from './meeting';

async function pdfText(bytes: Uint8Array) {
  const [pdf, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdf.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdf.getDocument({ data: bytes });
  try {
    const doc = await task.promise;
    const pages: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const text = await page.getTextContent();
      pages.push(
        text.items
          .map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : ''))
          .join('')
      );
      page.cleanup();
    }
    return pages.join('\n');
  } finally {
    await task.destroy();
  }
}
function wordText(bytes: Uint8Array) {
  const name = 'word/document.xml';
  const xml = unzipSync(bytes, {
    filter: (entry) => entry.name === name && entry.originalSize <= 10000000,
  })[name];
  if (!xml) throw Error();
  const doc = new DOMParser().parseFromString(
    new TextDecoder('utf-8', { fatal: true }).decode(xml),
    'application/xml'
  );
  if (doc.querySelector('parsererror')) throw Error();
  return Array.from(doc.getElementsByTagNameNS('*', 'p'), (p) =>
    Array.from(p.getElementsByTagNameNS('*', 't'), (node) => node.textContent).join('')
  ).join('\n');
}
export async function readDocument(file: File): Promise<Source> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (!ext || !['txt', 'md', 'pdf', 'docx', 'html', 'htm'].includes(ext))
    throw Error(file.name + ' · TXT, MD, PDF, DOCX, HTML 파일을 선택하세요.');
  if (file.size > 10000000) throw Error(file.name + ' · 파일 크기는 최대 10MB입니다.');
  let body: string;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    body =
      ext === 'pdf'
        ? await pdfText(bytes)
        : ext === 'docx'
          ? wordText(bytes)
          : new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (ext === 'html' || ext === 'htm') {
      const template = new DOMParser().parseFromString('', 'text/html').createElement('template');
      template.innerHTML = body;
      template.content
        .querySelectorAll('script,style,noscript,template,iframe,object,svg,head,title,[hidden]')
        .forEach((el) => el.remove());
      template.content
        .querySelectorAll('br,p,li,div,tr,td,h1,h2,h3,h4,section')
        .forEach((el) => el.after('\n'));
      body = (template.content.textContent ?? '')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .join('\n');
    }
    if (!body.trim() || body.includes('\0')) throw Error();
  } catch {
    throw Error(
      file.name + ' · 본문을 읽지 못했습니다. 스캔본이나 잠긴 파일은 본문을 직접 붙여 넣어 주세요.'
    );
  }
  if (body.length > 500000) throw Error(file.name + ' · 본문을 50만 자 이내로 나누어 주세요.');
  return { name: file.name, body };
}
