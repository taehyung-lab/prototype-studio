import type { Layout, Work, WorkTable } from './ai-schema';

/**
 * 업무 목록의 규칙을 읽는 순수 코드. AI가 보낸 규칙이 서로 맞는지 검사하고, 규칙과 가상 자료에서
 * '무엇을 넣으면 무엇이 나와야 하는지'를 계산한다. 화면에서 실제로 동작하는 코드는 work-screen.ts에 따로 있어,
 * 여기서 계산한 기대 결과로 그 화면을 조작해 확인할 수 있다.
 */
type Row = string[];
const plain = (value: string) => value.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
export const columnAt = (t: WorkTable, id: string) => t.columns.findIndex((c) => c.id === id);
const labelOf = (t: WorkTable, id: string) => t.columns[columnAt(t, id)]?.label ?? id;
export const labels = (t: WorkTable, ids: string[]) => ids.map((id) => labelOf(t, id)).join('·');

/** 시연 안에서 규칙이 보이는 자리. id와 위치 이름(data-area)을 화면, 요구사항 연결, 버전 비교가 함께 쓴다. */
export const partNames = {
  list: '목록',
  search: '검색',
  register: '등록',
  detail: '상세',
} as const;
export type Part = keyof typeof partNames;
export const partId = (t: WorkTable, part: string) => 'work-' + t.id + '-' + part;
export const partArea = (t: WorkTable, part: Part) =>
  partId(t, part) + ' · ' + t.title + ' ' + partNames[part];
export const contextArea = 'work-context · 공통 선택';

/** 요구사항 키와 그 규칙을 보여 주는 자리. */
export function workLinks(layout: Layout): { point: string; area: string }[] {
  const { work } = layout;
  if (!work) return [];
  const at = (points: string[], area: string) => points.map((point) => ({ point, area }));
  const links = [
    ...at(work.contextPoints, contextArea),
    ...work.tables.flatMap((t) => [
      ...at(t.points, partArea(t, 'list')),
      ...at(t.search?.points ?? [], partArea(t, 'search')),
      ...at(t.register?.points ?? [], partArea(t, 'register')),
      ...at(
        t.unique.flatMap((u) => u.points),
        partArea(t, t.register ? 'register' : 'list')
      ),
    ]),
  ];
  return links.filter(
    (l, i) => links.findIndex((x) => x.point === l.point && x.area === l.area) === i
  );
}

const sameKey = (t: WorkTable, columns: string[], a: Row, b: Row) =>
  columns.every((id) => {
    const at = columnAt(t, id);
    return !!plain(a[at] ?? '') && plain(a[at] ?? '') === plain(b[at] ?? '');
  });
/** 이 행을 더하면 어기는 첫 중복 규칙. */
export const violated = (t: WorkTable, row: Row, rows: Row[] = t.rows) =>
  t.unique.find((u) => rows.some((r) => sameKey(t, u.columns, r, row)));

export function searchRows(t: WorkTable, by: string, query: string, rows: Row[] = t.rows): Row[] {
  const { match, multiple } = t.search!;
  const words = (multiple ? query.normalize('NFKC').split(';') : [query])
    .map(plain)
    .filter(Boolean);
  const hit = (cell: string) =>
    words.some((w) => (match === '부분' ? plain(cell).includes(w) : plain(cell) === w));
  return words.length ? rows.filter((r) => hit(r[columnAt(t, by)]!)) : rows;
}

/** 앞뒤가 맞지 않아 동작시킬 수 없는 규칙의 이유. 없으면 undefined. */
export function workProblem({ context, tables }: Work): string | undefined {
  const repeated = (ids: string[]) => ids.find((id, i) => ids.indexOf(id) !== i);
  const twice = repeated(tables.map((t) => t.id)) ?? repeated(context.map((c) => c.column));
  if (twice) return '이름 ' + twice + '이 겹칩니다';
  for (const { column } of context)
    if (!tables.some((t) => columnAt(t, column) >= 0))
      return '공통 선택의 열 ' + column + '이 없습니다';
  for (const t of tables) {
    const at = '‘' + t.title + '’ ';
    const again = repeated(t.columns.map((c) => c.id)) ?? repeated(t.columns.map((c) => c.label));
    if (again) return at + '열 ' + again + '이 겹칩니다';
    const used = [...(t.search?.columns ?? []), ...t.unique.flatMap((u) => u.columns)];
    const ghost = used.find((id) => columnAt(t, id) < 0);
    if (ghost) return at + '규칙이 가리키는 열 ' + ghost + '이 없습니다';
    if (!t.columns[0]!.list) return at + '첫 열은 목록에 보여야 합니다';
    if (t.rows.some((r) => r.length !== t.columns.length)) return at + '행의 칸 수가 열과 다릅니다';
    for (const [i, c] of t.columns.entries()) {
      const cells = t.rows.map((r) => r[i]!);
      const shared = context.some((x) => x.column === c.id);
      if (shared && cells.some((cell) => !cell.trim())) return at + c.label + ' 값이 비어 있습니다';
      if (c.type === 'auto' && (cells.some((cell) => !/\d+$/.test(cell)) || repeated(cells)))
        return at + '자동 번호 ' + c.label + '의 값이 겹치거나 숫자로 끝나지 않습니다';
      if (c.options.length && cells.some((cell) => cell && !c.options.includes(cell)))
        return at + c.label + '에 선택지에 없는 값이 있습니다';
      if (c.type === 'number' && cells.some((cell) => cell && !Number.isFinite(Number(cell))))
        return at + c.label + '에 숫자가 아닌 값이 있습니다';
      if (c.type === 'date' && cells.some((cell) => cell && !/^\d{4}-\d{2}-\d{2}$/.test(cell)))
        return at + c.label + '에 날짜(2026-01-31)가 아닌 값이 있습니다';
    }
    if (t.rows.some((row, i) => violated(t, row, t.rows.slice(0, i))))
      return at + '처음 자료가 이미 중복 규칙에 어긋납니다';
  }
}

/** 버전 비교와 진행 자료에 쓰는 규칙 설명. 내부 이름 대신 화면에 보이는 열 이름으로 적는다. */
export const describeSearch = (t: WorkTable) =>
  t.search
    ? [
        '조건 ' + labels(t, t.search.columns),
        t.search.required ? '조건 필수' : '전체 조건 가능',
        t.search.match === '부분' ? '부분 일치' : '전체 일치',
        t.search.multiple ? '세미콜론 여러 건' : '한 건씩',
      ].join(', ')
    : '';
export const describeUnique = (t: WorkTable, u: WorkTable['unique'][number]) =>
  labels(t, u.columns) + '이 모두 같으면 막음' + (u.assumed ? ' (가정)' : '');
export const describeColumns = (t: WorkTable) =>
  t.columns.map((c) =>
    [
      c.label,
      { text: '글', number: '숫자', date: '날짜', select: '선택', auto: '자동 번호' }[c.type],
      ...(c.options.length ? [c.options.join('/')] : []),
      c.required ? '필수' : '선택 입력',
      ...(c.list ? [] : ['상세에만']),
    ].join(' ')
  );

/** 시연 화면을 실제로 조작하는 한 단계. 화면 안의 실행 코드(work-screen.ts)가 입력란과 버튼에 그대로 넣는다. */
export type Step =
  | { do: 'pick'; column: string; value: string }
  | { do: 'search'; by: string; query: string; enter?: boolean }
  | { do: 'register'; values: Row }
  | { do: 'open'; row: number }
  | { do: 'back' };
/** 조작이 끝난 뒤 화면에서 읽은 것. rows는 목록에 보이는 열, detail은 상세의 모든 열이다. */
export type Observed = { rows: Row[]; empty: string; error: string; detail: Row };
export type OperationCase = {
  id: string;
  points: string[];
  name: string;
  table: string;
  steps: Step[];
  expect: Partial<Observed>;
};
export type OperationResult = { id: string; ok: boolean; actual: string };

const listed = (t: WorkTable, rows: Row[]) =>
  rows.map((r) => r.filter((_, i) => t.columns[i]!.list));
function withNumber(t: WorkTable, row: Row): Row {
  return row.map((cell, i) => {
    if (t.columns[i]!.type !== 'auto') return cell;
    const last = t.rows.at(-1)![i]!;
    const digits = /\d+$/.exec(last)![0];
    // 날짜와 순번을 이은 번호는 Number의 정밀도를 넘으므로 자릿수 그대로 센다.
    const top = t.rows.map((r) => BigInt(/\d+$/.exec(r[i]!)![0])).reduce((x, y) => (x > y ? x : y));
    return last.slice(0, -digits.length) + String(top + 1n).padStart(digits.length, '0');
  });
}
const samples = { text: '확인용', number: '987654', date: '2031-12-31' };
/** 원래 행을 바탕으로 필수 값을 채우고, keep이 아닌 열을 바꿔 중복 규칙을 피한 등록 값. */
function entry(work: Work, t: WorkTable, source: Row, keep: string[]): Row {
  const shared = work.context.map((c) => c.column);
  const free = t.unique.flatMap((u) => u.columns);
  return source.map((cell, i) => {
    const c = t.columns[i]!;
    if (c.type === 'auto') return '';
    if (keep.includes(c.id) || shared.includes(c.id)) return cell;
    if (c.type === 'select') return cell || (c.required ? selectable(t, i)[0]! : '');
    return free.includes(c.id) || (c.required && !cell) ? samples[c.type] : cell;
  });
}
/** 선택 열에서 고를 수 있는 값. 선택지를 적지 않았으면 자료에 있는 값이다. */
export function selectable(t: WorkTable, i: number) {
  const { options } = t.columns[i]!;
  return options.length ? options : [...new Set(t.rows.map((r) => r[i]!).filter(Boolean))];
}

/** 규칙마다 실제로 조작해 볼 것과 기대 결과. AI의 설명이 아니라 규칙과 가상 자료에서만 만든다. */
export function operationCases(work: Work): OperationCase[] {
  const cases: OperationCase[] = [];
  for (const t of work.tables) {
    const add = (name: string, points: string[], steps: Step[], expect: Partial<Observed>) =>
      cases.push({ id: t.id + '-' + cases.length, points, name, table: t.id, steps, expect });
    const shared = work.context.filter((c) => columnAt(t, c.column) >= 0);
    const pick = (row: Row): Step[] =>
      shared.map(({ column }) => ({ do: 'pick', column, value: row[columnAt(t, column)]! }));
    const inContext = (row: Row) =>
      t.rows.filter((r) =>
        shared.every(({ column }) => r[columnAt(t, column)] === row[columnAt(t, column)])
      );
    add('처음 목록의 모든 행 보기', t.points, [], { rows: listed(t, t.rows), empty: '' });
    if (shared.length)
      add(
        shared.map((c) => c.label).join('·') + ' 선택을 화면을 옮겨도 유지',
        work.contextPoints,
        [...pick(t.rows.at(-1)!), { do: 'open', row: 0 }, { do: 'back' }],
        { rows: listed(t, inContext(t.rows.at(-1)!)) }
      );
    if (t.search) {
      const { columns, points, multiple, match, required, empty } = t.search;
      const by =
        columns.find((id) => new Set(t.rows.map((r) => r[columnAt(t, id)])).size > 1) ??
        columns[0]!;
      const label = labelOf(t, by);
      const values = [...new Set(t.rows.map((r) => r[columnAt(t, by)]!).filter(Boolean))];
      const [one = '', two] = values;
      const look = (name: string, query: string, enter = false) => {
        const rows = searchRows(t, by, query);
        add(name + ' ‘' + query + '’', points, [{ do: 'search', by, query, enter }], {
          rows: listed(t, rows),
          empty: rows.length ? '' : empty,
          error: '',
        });
      };
      look(label + ' 한 건 검색', one);
      if (two) look(label + ' 다른 값 검색(Enter)', two, true);
      if (two && multiple) look(label + ' 여러 건 검색', one + ';' + two);
      if (match === '부분' && one.length > 1) look(label + ' 일부로 검색', one.slice(-3));
      look(label + ' 없는 값 검색', '없는값-000');
      if (required)
        add(
          '조건을 고르지 않으면 조회하지 않고 알림',
          points,
          [{ do: 'search', by: '', query: one }],
          {
            rows: listed(t, t.rows),
            error: '검색 조건',
          }
        );
      for (const id of columns.filter((id) => id !== by)) {
        const value = t.rows.map((r) => r[columnAt(t, id)]!).find(Boolean);
        if (value)
          add(
            labelOf(t, id) + ' 조건으로 검색 ‘' + value + '’',
            points,
            [{ do: 'search', by: id, query: value }],
            {
              rows: listed(t, searchRows(t, id, value)),
            }
          );
      }
    }
    if (!t.register) continue;
    const { points } = t.register;
    const fresh = t.rows.map((r) => entry(work, t, r, [])).find((r) => !violated(t, r));
    if (fresh) {
      const saved = withNumber(t, fresh);
      const place = [...t.rows, saved].filter((r) =>
        shared.every(({ column }) => r[columnAt(t, column)] === saved[columnAt(t, column)])
      );
      add(
        '등록한 건을 목록과 상세에서 확인',
        points,
        [...pick(fresh), { do: 'register', values: fresh }],
        {
          rows: listed(t, place),
          detail: saved,
          error: '',
        }
      );
    }
    for (const u of t.unique) {
      const label = labels(t, u.columns);
      const source = t.rows.find((r) => {
        const again = entry(work, t, r, u.columns);
        return violated(t, again) === u;
      });
      if (!source) continue;
      const again = entry(work, t, source, u.columns);
      add('같은 ' + label + ' 등록 막기', u.points, [{ do: 'register', values: again }], {
        rows: listed(t, t.rows),
        error: u.message,
      });
      // 공통 선택이 규칙에 들어 있으면 나머지 값이 같아도 다른 공연·회차에는 등록할 수 있어야 한다.
      const scope = shared.filter((c) => u.columns.includes(c.column));
      if (!scope.length || scope.length === u.columns.length) continue;
      const moved = t.rows
        .map((other) =>
          again.map((cell, i) =>
            shared.some((c) => columnAt(t, c.column) === i) ? other[i]! : cell
          )
        )
        .find((row) => !violated(t, row));
      if (moved)
        add(
          '같은 값이라도 다른 ' + scope.map((c) => c.label).join('·') + '에는 등록 허용',
          u.points,
          [{ do: 'register', values: moved }],
          { detail: withNumber(t, moved), error: '' }
        );
    }
  }
  return cases;
}
