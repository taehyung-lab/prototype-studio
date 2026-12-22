import { unzipSync } from 'fflate';
import type { Sheet, Source } from './meeting';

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
/** 셀 메모는 본문에 넣지 않는다. 빠진 것을 사용자가 알 수 있게 위치만 센다. */
function unreadNotes(bytes: Uint8Array) {
  const files = unzipSync(bytes, {
    filter: (e) =>
      /^xl\/(comments\/?[^/]*|threadedComments\/[^/]+)\.xml$/.test(e.name) &&
      e.originalSize <= 5000000,
  });
  const cells = new Set<string>();
  for (const [path, data] of Object.entries(files))
    for (const [, ref] of new TextDecoder()
      .decode(data)
      .matchAll(/<(?:\w+:)?(?:comment|threadedComment)\s[^>]*?\bref="([A-Z]+\d+)"/g))
      cells.add(path.replace(/\D/g, '') + ':' + ref);
  const names = [...cells].map((cell) => cell.split(':')[1]!);
  const shown = names.slice(0, 5).join(', ') + (names.length > 5 ? ' 외' : '');
  return names.length ? ['셀 메모 ' + names.length + '개(' + shown + ')를 읽지 않음'] : undefined;
}
function workbookText(bytes: Uint8Array) {
  let remaining = 20000000;
  const xml = unzipSync(bytes, {
    filter: (e) => {
      if (
        !/^xl\/(sharedStrings|workbook|_rels\/workbook|worksheets\/sheet\d+)\.xml(\.rels)?$/.test(
          e.name
        )
      )
        return false;
      remaining -= e.originalSize;
      if (remaining < 0) throw Error();
      return true;
    },
  });
  function nodes(path: string, tag: string) {
    const data = xml['xl/' + path];
    if (!data) return [];
    const doc = new DOMParser().parseFromString(new TextDecoder().decode(data), 'application/xml');
    if (doc.querySelector('parsererror')) throw Error();
    return Array.from(doc.getElementsByTagNameNS('*', tag));
  }
  const strings = nodes('sharedStrings.xml', 'si').map((el) => el.textContent);
  const files = new Map(
    nodes('_rels/workbook.xml.rels', 'Relationship').map((r) => [
      r.getAttribute('Id'),
      r.getAttribute('Target')?.replace(/^\/?(xl\/)?/, ''),
    ])
  );
  const info = nodes('workbook.xml', 'sheet');
  // 시트 번호는 파일 번호와 다를 수 있다. 관계 파일이 있으면 그것으로 짝을 찾는다.
  const infoOf = (path: string) =>
    info.find((n) =>
      files.size
        ? files.get(n.getAttribute('r:id')) === path
        : n.getAttribute('sheetId') === path.replace(/\D/g, '')
    );
  const sheets: Sheet[] = [];
  let line = 0;
  let length = 0;
  const text = Object.keys(xml)
    .filter((k) => k.startsWith('xl/worksheets/'))
    .map((path) => {
      const sheet = path.slice(3);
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
      const found = infoOf(sheet);
      const name = found?.getAttribute('name') ?? sheet.slice(0, -4);
      const body = rows.length ? [name, ...rows].join('\n') : '';
      if (body)
        sheets.push({
          name,
          line,
          ...(/hidden/i.test(found?.getAttribute('state') ?? '') && { hidden: true }),
        });
      line += body.split('\n').length;
      return body;
    })
    .join('\n');
  return { text, sheets };
}

export async function readDocument(file: File): Promise<Source> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (!ext || !['txt', 'md', 'pdf', 'docx', 'xlsx', 'html', 'htm'].includes(ext))
    throw Error(file.name + ' · TXT, MD, PDF, DOCX, XLSX, HTML 파일을 선택하세요.');
  if (file.size > 10000000) throw Error(file.name + ' · 파일 크기는 최대 10MB입니다.');
  let body: string;
  let gaps: string[] | undefined;
  let sheets: Sheet[] | undefined;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (ext === 'xlsx') ({ text: body, sheets } = workbookText(bytes));
    else
      body =
        ext === 'pdf'
          ? await pdfText(bytes)
          : ext === 'docx'
            ? wordText(bytes)
            : new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (ext === 'xlsx') gaps = unreadNotes(bytes);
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
  return { name: file.name, body, ...(sheets && { sheets }), ...(gaps && { gaps }) };
}
