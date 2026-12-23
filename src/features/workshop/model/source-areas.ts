import type { Source } from './meeting';
import { tableCells, tableRows, type TableRow } from './source-table';

/**
 * 자료를 시트 단위(시트가 없는 문서는 전체)로 보고 용도를 추천한다.
 * 추천은 모양만 본 것이라 뜻을 보장하지 않는다. 사용자가 고르기 전에는 모든 줄을 분석에 보낸다.
 * 고르면 반복되는 값만 빼고, 결정처럼 보이는 줄과 다른 자료에 나온 이름의 행은 머리글과 함께 남긴다.
 */
export type Purpose = '회의·결정' | '값 조회용' | '혼합';
export type Area = {
  /** 시트 이름. 시트가 없는 문서는 빈 문자열이다. */
  name: string;
  start: number;
  end: number;
  hidden: boolean;
  purpose: Purpose;
  /** 반복되는 값의 행. */
  values: TableRow[];
  /** 표 안에 있지만 결정일 수 있어 항상 보내는 줄. */
  kept: number[];
};
// 표가 이보다 짧으면 나눠도 줄어드는 양이 작다.
const longTable = 30;
const decisionWords =
  /합의|결정|결론|확정|하기로|보류|미정|미확정|논의|협의|검토|추후|요청|변경|취소|철회|불가|금지|제외|않기|않는다|담당|회의|\d차|\b(?:agreed|decided|decision|tbd|todo|pending)\b/i;
const decisionHeader = /안건|합의|결정|결론|의견|질문|답변|논의|요구|요청|할\s*일|담당|검토/;
const meetingKinds = new Set(['회의록', '합의서', 'Q&A', '요청서']);
export const looksDecided = (line: string) => decisionWords.test(line);

/** 시트 위치. 사용자가 본문을 고쳐 시트 이름 줄이 어긋나면 나누지 않는다. */
export function sheetsOf({ body, sheets = [] }: Pick<Source, 'body' | 'sheets'>) {
  const lines = body.split('\n');
  return sheets.every((s) => lines[s.line] === s.name) ? sheets : [];
}
const known = new WeakMap<Source, Area[]>();
/** 큰 표를 여러 번 훑지 않게 자료마다 한 번만 계산한다. 자료는 고칠 때 새 객체가 된다. */
export function areasOf(source: Source) {
  const areas = known.get(source) ?? splitAreas(source);
  known.set(source, areas);
  return areas;
}
function splitAreas(source: Source): Area[] {
  const lines = source.body.split('\n');
  const sheets = sheetsOf(source);
  const bounds = sheets.length
    ? sheets.map((s, i) => ({
        name: s.name,
        start: s.line,
        end: sheets[i + 1]?.line ?? lines.length,
        hidden: !!s.hidden,
      }))
    : [{ name: '', start: 0, end: lines.length, hidden: false }];
  return bounds.map((area) => {
    const tables = meetingKinds.has(source.kind ?? '')
      ? []
      : tableRows(lines, area.start, area.end, !!area.name);
    const values: TableRow[] = [];
    const kept: number[] = [];
    for (const rows of tables) {
      if (rows.length < longTable || decisionHeader.test(lines[rows[0]!.header]!)) continue;
      // 거의 비어 있는 열(비고 등)에 적힌 글은 반복 값이 아니다.
      const filled: number[] = [];
      for (const row of rows)
        row.cells.forEach((cell, i) => {
          if (cell) filled[i] = (filled[i] ?? 0) + 1;
        });
      const special = (row: TableRow) =>
        looksDecided(lines[row.line]!) ||
        row.cells.some((cell, i) => cell && filled[i]! < rows.length / 10);
      const plain = rows.filter((row) => !special(row));
      // 절반 넘게 결정처럼 보이면 값을 찾는 표로 보지 않는다.
      if (plain.length < rows.length / 2) continue;
      values.push(...plain);
      kept.push(...rows.filter(special).map((row) => row.line));
    }
    const skip = new Set(values.flatMap((row) => [row.line, row.header]));
    let other = false;
    for (let i = area.start + (area.name ? 1 : 0); i < area.end; i++)
      if (lines[i]!.trim() && !skip.has(i)) other = true;
    return {
      ...area,
      values,
      kept,
      purpose: !values.length ? '회의·결정' : other ? '혼합' : '값 조회용',
    };
  });
}
/** 사용자가 값만 찾기로 고른 영역. */
export const lookupAreas = (source: Source) =>
  source.lookup?.length
    ? areasOf(source).filter((a) => a.values.length && source.lookup!.includes(a.name))
    : [];

const searchable = (cell: string) =>
  cell.length > 1 && cell.length <= 40 && /[^\d\s.,:%₩$()/+-]/.test(cell);
/** 이름이 그대로 나오는지. '문구 1'은 '문구 12'에, 'A1'은 'BA1'에 나온 것이 아니다. */
function includesName(text: string, name: string) {
  const part = /[0-9A-Za-z]/;
  const joined = (inner: string, outer = '') => part.test(inner) && part.test(outer);
  for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1))
    if (!joined(name[0]!, text[at - 1]) && !joined(name.at(-1)!, text[at + name.length]))
      return true;
  return false;
}
/** text에 나온 이름이 있는 행. 이름이 길수록 우연히 겹친 것이 아니므로 앞에 둔다. */
export function findRows({ values }: Area, text: string) {
  const known = new Map<string, boolean>();
  // 두 글자씩 먼저 맞춰 보면 긴 글을 행마다 끝까지 훑지 않아도 된다.
  const pairs = new Set<string>();
  for (let i = 1; i < text.length; i++) pairs.add(text.slice(i - 1, i + 1));
  const possible = (cell: string) => {
    for (let i = 1; i < cell.length; i++) if (!pairs.has(cell.slice(i - 1, i + 1))) return false;
    return true;
  };
  const mentioned = (cell: string) => {
    if (!known.has(cell))
      known.set(cell, searchable(cell) && possible(cell) && includesName(text, cell));
    return known.get(cell)!;
  };
  return values
    .map((row) => ({
      row,
      name: row.cells.reduce((best, c) => (c.length > best && mentioned(c) ? c.length : best), 0),
    }))
    .filter((x) => x.name)
    .sort((a, b) => b.name - a.name || a.row.line - b.row.line)
    .map((x) => x.row);
}

/** 한 번의 분석에 함께 보내는 조회 값의 크기. */
const lookupRoom = 10000;
export type Choice = {
  /** 보낼 줄 번호(0부터). 빈 줄은 없다. */
  lines: number[];
  /** 보내지 않는 반복 값과, 다른 자료에 이름이 나와 함께 보내는 값의 수. */
  skipped: { name: string; count: number; found: number }[];
};
/** 자료마다 분석에 보낼 줄. 값만 찾기로 고른 영역이 없으면 모든 줄이다. */
export function chosenLines(sources: Source[]): Choice[] {
  const areas = sources.map(lookupAreas);
  const split = sources.map((s) => s.body.split('\n'));
  const values = areas.map((list) => new Set(list.flatMap((a) => a.values.map((r) => r.line))));
  const lines = split.map((all, i) =>
    all.flatMap((line, n) => (line.trim() && !values[i]!.has(n) ? [n] : []))
  );
  if (!areas.some((list) => list.length)) return lines.map((l) => ({ lines: l, skipped: [] }));
  const text = lines.map((list, i) => list.map((n) => split[i]![n]).join('\n')).join('\n');
  let room = lookupRoom;
  return sources.map((_, i) => {
    const added: number[] = [];
    const skipped = areas[i]!.map((area) => {
      let found = 0;
      for (const row of findRows(area, text)) {
        const size = split[i]![row.line]!.length;
        if (size > room) break;
        room -= size;
        added.push(row.line);
        found++;
      }
      return { name: area.name, count: area.values.length - found, found };
    });
    return { lines: [...lines[i]!, ...added].sort((a, b) => a - b), skipped };
  });
}
/** 표 값이 요구사항에 이름으로는 나오지 않지만 열 이름이 나오면 그 값은 아직 모르는 것이다. */
export const mentionedColumns = ({ values }: Area, lines: string[], text: string) => [
  ...new Set(
    [...new Set(values.map((row) => row.header))]
      .flatMap((header) => tableCells(lines[header]))
      .filter((cell) => cell.length > 1 && text.includes(cell))
  ),
];
