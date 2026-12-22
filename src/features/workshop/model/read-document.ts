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
function workbookText(bytes: Uint8Array) {
  let remaining = 20000000;
  const xml = unzipSync(bytes, {
    filter: (e) => {
      if (!/^xl\/(sharedStrings|workbook|worksheets\/sheet\d+)\.xml$/.test(e.name)) return false;
      remaining -= e.originalSize;
      if (remaining < 0) throw Error();
      return true;
    },
  });
  function nodes(path: string, tag: string) {
    const data = xml['xl/' + path + '.xml'];
    if (!data) return [];
    const doc = new DOMParser().parseFromString(new TextDecoder().decode(data), 'application/xml');
    if (doc.querySelector('parsererror')) throw Error();
    return Array.from(doc.getElementsByTagNameNS('*', tag));
  }
  const strings = nodes('sharedStrings', 'si').map((el) => el.textContent);
  const names = nodes('workbook', 'sheet');
  let length = 0;
  return Object.keys(xml)
    .filter((k) => k.startsWith('xl/worksheets/'))
    .map((path) => {
      const sheet = path.slice(3, -4);
      const rows = nodes(sheet, 'row')
        .map((row) => {
          const values: string[] = [];
          for (const c of Array.from(row.children)) {
            const letters = c.getAttribute('r')?.match(/^[A-Z]+/)?.[0];
            const idx = letters
              ? [...letters].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1
              : values.length;
            if (idx > 16383) throw Error();
            const value = c.getElementsByTagNameNS('*', 'v')[0]?.textContent ?? '';
            const type = c.getAttribute('t');
            values[idx] =
              type === 's'
                ? (strings[Number(value)] ?? '')
                : type === 'inlineStr'
                  ? c.textContent
                  : value;
            length += values[idx]!.length;
            if (length > 500000) throw Error();
          }
          length += values.length;
          return values.join('\t');
        })
        .filter((r) => r.trim());
      const name = names
        .find((n) => n.getAttribute('sheetId') === sheet.replace(/\D/g, ''))
        ?.getAttribute('name');
      return rows.length ? [name ?? sheet, ...rows].join('\n') : '';
    })
    .join('\n');
}

export async function readDocument(file: File): Promise<Source> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (!ext || !['txt', 'md', 'pdf', 'docx', 'xlsx', 'html', 'htm'].includes(ext))
    throw Error(file.name + ' · TXT, MD, PDF, DOCX, XLSX, HTML 파일을 선택하세요.');
  if (file.size > 10000000) throw Error(file.name + ' · 파일 크기는 최대 10MB입니다.');
  let body: string;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    body =
      ext === 'xlsx'
        ? workbookText(bytes)
        : ext === 'pdf'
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
