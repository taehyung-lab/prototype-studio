import { unzipSync } from 'fflate';
import { addData, addScriptData, emptyData, type DataText } from './data-text';
import type { Sheet, Source } from './meeting';

/** 거절하는 까닭을 그대로 사용자에게 보여 줄 오류. */
class Unreadable extends Error {}
export const picturesGap = (count: number) => (count ? ['그림 ' + count + '장을 읽지 않음'] : []);
/** 압축 문서(DOCX·XLSX)에 들어 있는 그림 수. */
function packedPictures(bytes: Uint8Array) {
  let count = 0;
  unzipSync(bytes, {
    filter: (e) => {
      if (/^(?:word|xl)\/media\/[^/]+$/.test(e.name)) count++;
      return false;
    },
  });
  return count;
}
const dataGaps = ({ pictures, history, secrets }: DataText) => [
  ...picturesGap(pictures),
  ...(history ? ['변경 이력 ' + history + '건을 읽지 않음'] : []),
  ...(secrets ? ['비밀값으로 보이는 항목 ' + secrets + '개를 뺌'] : []),
];
function jsonText(raw: string) {
  const found = emptyData();
  let data: unknown;
  try {
    data = JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch {
    throw new Unreadable('JSON 형식이 올바르지 않습니다. 원본을 다시 내보내 주세요.');
  }
  addData(data, '', found);
  if (!found.lines.length)
    throw new Unreadable('읽을 글이 없습니다. 내용이 든 원본인지 확인해 주세요.');
  return { text: found.lines.join('\n'), gaps: dataGaps(found) };
}
/** 태그 사이의 글과, 스크립트에 값으로 담긴 자료를 읽는다. 스크립트는 실행하지 않는다. */
function htmlText(raw: string) {
  const template = new DOMParser().parseFromString('', 'text/html').createElement('template');
  template.innerHTML = raw;
  const page = template.content;
  const found = emptyData();
  let code = 0;
  let stored = false;
  for (const script of page.querySelectorAll('script')) {
    const text = script.textContent;
    if (/json/i.test(script.type)) {
      try {
        const before = found.lines.length;
        addData(JSON.parse(text), '', found);
        stored ||= found.lines.length > before;
      } catch {
        // 자료 자리가 비었거나 깨졌다. 읽은 글이 적으면 아래에서 알린다.
      }
    } else {
      code += text.length;
      addScriptData(text, found);
    }
  }
  page
    .querySelectorAll('script,style,noscript,template,iframe,object,svg,head,title,[hidden]')
    .forEach((el) => el.remove());
  found.pictures += page.querySelectorAll('img').length;
  page.querySelectorAll('br,p,li,div,tr,td,h1,h2,h3,h4,section').forEach((el) => el.after('\n'));
  const lines = (page.textContent ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const text = [...lines, ...found.lines].join('\n');
  // 글보다 프로그램이 훨씬 길면 자료를 따로 불러와 보여 주는 뷰어일 수 있다.
  const viewer = !stored && code > 1000 && code > text.length * 10;
  return {
    text,
    shell: viewer,
    gaps: [
      ...(viewer
        ? [
            '버튼 같은 화면 글자만 있을 수 있음. 본문을 확인하고 내용이 든 원본(JSON·PDF 등)을 올려 주세요',
          ]
        : []),
      ...dataGaps(found),
    ],
  };
}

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
    const drawn: number[] = [];
    const paints = [pdf.OPS.paintImageXObject, pdf.OPS.paintInlineImageXObject] as number[];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const text = await page.getTextContent();
      pages.push(
        text.items
          .map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : ''))
          .join('')
      );
      const { fnArray } = await page.getOperatorList();
      if (fnArray.some((fn) => paints.includes(fn))) drawn.push(i);
      page.cleanup();
    }
    const shown = drawn.slice(0, 5).join(', ') + (drawn.length > 5 ? ' 외' : '');
    return {
      text: pages.join('\n'),
      gaps: drawn.length
        ? ['그림이 있는 ' + drawn.length + '쪽(' + shown + '쪽)의 그림을 읽지 않음']
        : [],
    };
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
  return names.length ? ['셀 메모 ' + names.length + '개(' + shown + ')를 읽지 않음'] : [];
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

export const documentTypes = ['txt', 'md', 'pdf', 'docx', 'xlsx', 'html', 'htm', 'json'];
export const documentNames = 'TXT, MD, PDF, DOCX, XLSX, HTML, JSON';
/** shell은 본문이 프로그램의 화면 글자뿐인 문서다. */
export async function readDocument(file: File): Promise<Source & { shell?: true }> {
  // 맥은 파일 이름의 자모를 나눠 준다. 합쳐 두어야 '기획' 같은 낱말로 자료 종류를 알아본다.
  const name = file.name.normalize('NFC');
  const ext = name.split('.').pop()?.toLowerCase();
  if (!ext || !documentTypes.includes(ext))
    throw Error(name + ' · ' + documentNames + ' 파일을 선택하세요.');
  // JSON은 그림을 글자로 품고 있어 크다. 그림을 뺀 본문은 아래에서 다시 잰다.
  const limit = ext === 'json' ? 50 : 10;
  if (file.size > limit * 1000000) throw Error(name + ' · 파일 크기는 최대 ' + limit + 'MB입니다.');
  let read: { text: string; gaps: string[]; sheets?: Sheet[]; shell?: boolean };
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (ext === 'pdf') read = await pdfText(bytes);
    else if (ext === 'docx')
      read = { text: wordText(bytes), gaps: picturesGap(packedPictures(bytes)) };
    else if (ext === 'xlsx')
      read = {
        ...workbookText(bytes),
        gaps: [...unreadNotes(bytes), ...picturesGap(packedPictures(bytes))],
      };
    else {
      const raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      read =
        ext === 'json'
          ? jsonText(raw)
          : ext === 'html' || ext === 'htm'
            ? htmlText(raw)
            : { text: raw, gaps: [] };
    }
    if (!read.text.trim() || read.text.includes('\0')) throw Error();
  } catch (e) {
    throw Error(
      name +
        ' · ' +
        (e instanceof Unreadable
          ? e.message
          : '본문을 읽지 못했습니다. 스캔본이나 잠긴 파일은 본문을 직접 붙여 넣어 주세요.'),
      { cause: e }
    );
  }
  const { text: body, gaps, sheets, shell } = read;
  if (body.length > 500000) throw Error(name + ' · 본문을 50만 자 이내로 나누어 주세요.');
  return {
    name,
    body,
    ...(sheets && { sheets }),
    ...(gaps.length && { gaps }),
    ...(shell && { shell }),
  };
}
