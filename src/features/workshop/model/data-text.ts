/**
 * JSON이나 스크립트에 담긴 자료를 사람이 읽는 줄로 바꾼다. 한 묶음(객체)이 '[어느 위치] 이름: 값 · 이름: 값' 한 줄이고,
 * 긴 글은 그 아래에 원래 줄 그대로 적는다. 질문과 답변, 채택 여부처럼 함께 봐야 하는 값이 흩어지지 않게 한다.
 * 그림, 변경 이력, 비밀값은 본문에 넣지 않고 수만 센다. 링크 주소와 프로그램이 붙인 번호·저장 시각은 뺀다.
 */
export type DataText = { lines: string[]; pictures: number; history: number; secrets: number };
export const emptyData = (): DataText => ({ lines: [], pictures: 0, history: 0, secrets: 0 });

const shortText = 80;
const secretName =
  /token|secret|passw(or)?d|pwd|api_?key|private_?key|access_?key|credential|authorization/i;
const secretShape =
  /^(?:figd_|gh[pousr]_|github_pat_|sk-|xox[abprs]-|AKIA|ntn_|secret_|Bearer )[\w.-]{8,}|^eyJ[\w-]+\.[\w-]+\./;
const historyName = /^(?:status|change|edit|activity|audit)?_?(?:logs?|history)$/i;
const madeId = /\d{8,}|[0-9a-f]{16,}|[0-9a-f]{8}-[0-9a-f]{4}-/i;

function skipped(name: string, value: string, found: DataText) {
  if (/^data:|^[A-Za-z0-9+/=_-]{300,}$/.test(value)) found.pictures++;
  // 이름이 '비밀번호'여도 띄어쓰기나 한글이 있으면 값이 아니라 설명이다.
  else if (secretShape.test(value) || (secretName.test(name) && !/[\s가-힣]/.test(value)))
    found.secrets++;
  else
    return (
      /^https?:\/\/\S+$/.test(value) ||
      (/^(?:id|uuid)$|Id$/.test(name) && madeId.test(value)) ||
      /(?:created|updated|edited|modified)_?At$/i.test(name)
    );
  return true;
}

export function addData(value: unknown, path: string, found: DataText) {
  if (value === null || value === undefined) return;
  const head = path ? '[' + path + '] ' : '';
  const name = path.split(' > ').at(-1)!;
  if (typeof value !== 'object') {
    const text = scalar(name, value, found);
    if (text) found.lines.push(...(head + text).split('\n'));
    return;
  }
  const entries: [string, unknown][] = Array.isArray(value)
    ? value.map((x, i) => [String(i + 1), x])
    : Object.entries(value);
  if (Array.isArray(value) && value.every((x) => typeof x !== 'object' || x === null)) {
    const text = list(name, value, found);
    if (text) found.lines.push(...(head + text).split('\n'));
    return;
  }
  const short: string[] = [];
  const long: string[] = [];
  const inner: [string, unknown][] = [];
  for (const [key, item] of entries) {
    const plain = Array.isArray(item) && item.every((x) => typeof x !== 'object' || x === null);
    if (Array.isArray(item) && historyName.test(key)) found.history += item.length;
    else if (item && typeof item === 'object' && !plain) inner.push([key, item]);
    else {
      const text = plain ? list(key, item, found) : scalar(key, item, found);
      if (!text) continue;
      (text.length > shortText || text.includes('\n') ? long : short).push(key + ': ' + text);
    }
  }
  if (short.length || long.length) {
    const first = (head + short.join(' · ')).trim();
    if (first) found.lines.push(first);
    found.lines.push(...long.flatMap((text) => text.split('\n')));
  }
  for (const [key, item] of inner)
    addData(item, Array.isArray(value) ? path + ' ' + key : path ? path + ' > ' + key : key, found);
}
function scalar(name: string, value: unknown, found: DataText) {
  if (value === null || value === undefined) return '';
  const text = String(value).replace(/\r\n?/g, '\n').trim();
  return !text || skipped(name, text, found) ? '' : text;
}
const list = (name: string, values: unknown[], found: DataText) =>
  values
    .map((x) => scalar(name, x, found))
    .filter(Boolean)
    .join(', ');

/**
 * 스크립트에서 'DEMO.AG = [...]'처럼 값만 적은 자료를 찾아 읽는다. 스크립트를 실행하지 않는다.
 * 함수나 계산이 섞인 객체는 화면을 그리는 코드이므로 건너뛴다.
 */
export function addScriptData(code: string, found: DataText) {
  const assigned = /([\w$.]+)\s*=\s*(?=[[{])/g;
  for (let match; (match = assigned.exec(code)); ) {
    const read = readLiteral(code, assigned.lastIndex);
    if (!read) continue;
    addData(read.value, match[1]!.replace(/^(?:window|globalThis)\./, ''), found);
    assigned.lastIndex = read.end;
  }
}
const escapes: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '', f: '', v: '', '0': '' };
/** 글자, 숫자, 목록, 객체만으로 된 값. 그 밖의 것이 있으면 undefined. */
function readLiteral(code: string, start: number): { value: unknown; end: number } | undefined {
  let at = start;
  class NotData extends Error {}
  const space = /(?:\s|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/y;
  const word = /-?(?:\d[\w.]*|\.\d+)|[A-Za-z_$가-힣][\w$가-힣]*/y;
  const take = (pattern: RegExp) => {
    pattern.lastIndex = at;
    const text = pattern.exec(code)?.[0] ?? '';
    at += text.length;
    return text;
  };
  const next = () => {
    take(space);
    return code[at];
  };
  function text() {
    const quote = code[at++];
    let out = '';
    for (; at < code.length; at++) {
      const c = code[at]!;
      if (c === quote) {
        at++;
        return out;
      }
      if (quote === '`' && c === '$' && code[at + 1] === '{') throw new NotData();
      if (c !== '\\') out += c;
      else {
        const e = code[++at]!;
        const hex = /^(?:u\{([0-9a-f]+)\}|u([0-9a-f]{4})|x([0-9a-f]{2}))/i.exec(
          code.slice(at, at + 10)
        );
        if (hex) {
          out += String.fromCodePoint(parseInt(hex[1] ?? hex[2] ?? hex[3]!, 16));
          at += hex[0].length - 1;
        } else out += e === '\n' ? '' : (escapes[e] ?? e);
      }
    }
    throw new NotData();
  }
  function value(): unknown {
    const c = next();
    if (c === '"' || c === "'" || c === '`') return text();
    if (c === '[' || c === '{') return group(c);
    const found = take(word);
    if (found === 'true' || found === 'false') return found === 'true';
    if (found === 'null' || found === 'undefined') return null;
    if (found && !Number.isNaN(Number(found))) return Number(found);
    throw new NotData();
  }
  function group(open: string) {
    const close = open === '[' ? ']' : '}';
    const items: [string, unknown][] = [];
    at++;
    while (next() !== close) {
      let key = String(items.length);
      if (open === '{') {
        key = /["']/.test(code[at] ?? '') ? text() : take(word);
        if (!key || next() !== ':') throw new NotData();
        at++;
      }
      items.push([key, value()]);
      if (next() === ',') at++;
      else if (code[at] !== close) throw new NotData();
    }
    at++;
    return open === '[' ? items.map(([, x]) => x) : Object.fromEntries(items);
  }
  try {
    return { value: value(), end: at };
  } catch (e) {
    if (e instanceof NotData || e instanceof RangeError) return undefined;
    throw e;
  }
}
