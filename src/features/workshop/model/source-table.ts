/**
 * 자료 본문에서 표를 찾는다. 표의 값은 머리글이 있어야 뜻을 알 수 있어 근거 줄과 함께 보낸다.
 * 세로줄이나 탭이 있다고 모두 표로 보면 일반 문장이 머리글로 섞이므로 표의 형식을 갖춘 줄만 본다.
 */
const bar = /(?<!\\)\|/;
/** 세로줄로 나눈 칸. 양 끝 세로줄은 있어도 없어도 된다. 나눌 세로줄이 없으면 빈 목록. */
function barCells(line = '') {
  const text = line.trim();
  if (!bar.test(text)) return [];
  return text
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(bar);
}
const isDivider = (line?: string) => {
  const cells = barCells(line);
  return cells.length > 0 && cells.every((cell) => /^\s*:?-+:?\s*$/.test(cell));
};
const tabCells = (line = '') => line.split('\t').filter((cell) => cell.trim()).length;

/** index 줄을 포함해 위아래로 이어진 같은 형식의 줄 범위. */
function blockAround(lines: string[], index: number, belongs: (line?: string) => boolean) {
  let start = index;
  let end = index + 1;
  while (start > 0 && belongs(lines[start - 1])) start--;
  while (end < lines.length && belongs(lines[end])) end++;
  return { start, end };
}

/** 표 한 줄의 칸. */
export const tableCells = (line = '') =>
  (line.includes('\t') ? line.split('\t') : barCells(line)).map((cell) => cell.trim());

/** 표에 속한 줄이면 그 표의 머리글 줄 번호, 아니면 undefined. */
export function tableHeader(lines: string[], index: number) {
  const hasBar = (line?: string) => barCells(line).length > 0;
  if (hasBar(lines[index])) {
    // 마크다운 표: 머리글 바로 아래에 칸 수가 같은 구분 줄(---|---)이 있다.
    const { start, end } = blockAround(lines, index, hasBar);
    for (let i = start; i <= index && i + 1 < end; i++)
      if (isDivider(lines[i + 1]) && barCells(lines[i]).length === barCells(lines[i + 1]).length)
        return i;
  }
  const hasTab = (line?: string) => !!line?.includes('\t');
  if (hasTab(lines[index])) {
    // 엑셀 등에서 온 탭 표: 두 칸 이상 채운 줄이 둘 이상 이어진다. 들여쓴 문장은 한 칸이다.
    const { start, end } = blockAround(lines, index, hasTab);
    const rows = [];
    for (let i = start; i < end && rows.length < 2; i++) if (tabCells(lines[i]) > 1) rows.push(i);
    if (rows.length === 2 && rows[0]! <= index) return rows[0];
  }
  return undefined;
}
/**
 * 값의 뜻을 알려 줄 머리글 후보. 시트 안에서는 한 칸짜리 줄이 표를 끊을 수 있어 시트의 첫 표 줄도 함께 준다.
 * 한 시트에 표가 둘이면 어느 쪽이 머리글인지 모양만으로 정할 수 없으므로 둘 다 돌려준다.
 */
export function tableHeaders(lines: string[], index: number, sheetStart?: number) {
  const near = tableHeader(lines, index);
  if (sheetStart === undefined || !lines[index]?.includes('\t'))
    return near === undefined ? [] : [near];
  let first = sheetStart;
  while (first < index && tabCells(lines[first]) < 2) first++;
  return [...new Set([first, near ?? first])].filter((n) => n < index || n === near);
}

export type TableRow = { line: number; header: number; cells: string[] };
/** start부터 end 앞까지의 표를 값의 행으로 나눈다. 시트는 전체를 한 표로 본다. */
export function tableRows(lines: string[], start: number, end: number, sheet: boolean) {
  const tables: TableRow[][] = [];
  let current: TableRow[] | undefined;
  let header: number | undefined;
  for (let i = start; i < end; i++) {
    const tab = lines[i]!.includes('\t');
    const bar = !tab && barCells(lines[i]).length > 0;
    if (!tab && !bar) {
      if (!sheet) header = undefined;
      continue;
    }
    if (isDivider(lines[i])) continue;
    if (tab ? tabCells(lines[i]) < 2 : header === undefined && !isDivider(lines[i + 1])) continue;
    if (header === undefined) {
      header = i;
      tables.push((current = []));
    } else current!.push({ line: i, header, cells: tableCells(lines[i]) });
  }
  return tables.filter((rows) => rows.length);
}
