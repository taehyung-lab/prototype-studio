import { z } from 'zod';
import type { ViewLayout } from './screen-spec';
import type { Item } from './source';

/**
 * 시안 그림을 그대로 화면으로 쓰기 위한 자리. 글자와 자리는 프로그램이 그림에서 읽고(server/read-text.ts),
 * AI는 몇 번 글자가 버튼인지처럼 번호로만 답한다. 여기서 그 번호를 항목과 자리로 바꾼다.
 * 자리의 단위는 시안을 화면에 보이는 크기(폭 1440까지)로 볼 때의 픽셀이다.
 */
export type Box = [x: number, y: number, w: number, h: number];
export type ReadText = { text: string; box: Box; words: { text: string; x: number; w: number }[] };
export type ReadPicture = { width: number; pieces: number[]; texts: ReadText[] };
type Column = { item: string; left: number; right: number; pad: number; center: boolean };
export type PictureTable = {
  /** 열 이름의 위쪽 끝. */
  top: number;
  rows: { top: number; bottom: number }[];
  columns: Column[];
  /** 표 안의 버튼과 칸. 자리는 행의 위쪽 끝에서 잰다. on은 행을 고르는 체크박스에만 있고, 시안에 체크된 행이다. */
  controls: { item: string; boxes: (Box | null)[]; on?: boolean[] }[];
};
export type ViewPicture = {
  width: number;
  /** 위에서부터 이어지는 그림 조각의 높이. */
  pieces: number[];
  /** name은 칸 밖에 적힌 이름표의 자리다. */
  at: Record<string, { box: Box; value?: Box; name?: Box }>;
  tables: PictureTable[];
  /** 접는 버튼이 있는 구역 제목 띠와, 접으면 함께 접히는 내용의 아래 끝. */
  bars: { box: Box; until: number }[];
  /** 왼쪽 전체 메뉴에 적힌 이름. */
  menu: { text: string; box: Box }[];
  /** 자리를 옮겨 비워야 할 곳. */
  covers: Box[];
  /** 읽은 글자를 고쳤거나 자리를 옮겨, 그림과 다르게 그려야 하는 항목. */
  changed: string[];
  /** 옮긴 항목이 원래 있던 자리. 색을 여기에서 읽는다. */
  from?: Record<string, Box>;
  /** 글자를 고친 항목. revalued는 그 가운데 칸 안의 값까지 고친 것이다. */
  reworded?: string[];
  revalued?: string[];
  /** 요청으로 바꾼 모양. */
  looks?: Record<string, string>;
  /** 그림에 자리가 없는 항목을 바로 아래에 둘 항목. */
  below?: string[];
};

/** AI의 답. 글자와 이름표를 되풀이해 적느라 오래 걸리지 않게 한 줄에 하나씩 짧게 적는다. */
export const marksAnswer = z.object({
  popup: z.boolean(),
  menu: z.string(),
  skip: z.string(),
  sample: z.string(),
  titles: z.array(z.string()),
  pairs: z.array(z.string()),
  controls: z.array(z.string()),
  tables: z.array(z.object({ columns: z.array(z.string()), rows: z.array(z.string()) })),
  bars: z.array(z.string()),
  fixes: z.array(z.string()),
});
const controlKinds = ['버튼', '탭', '입력칸', '선택상자', '체크박스', '라디오'] as const;
/** 답을 풀어 놓은 것. 번호는 읽은 글자의 번호다. */
export type Marks = {
  popup: boolean;
  /** 왼쪽 전체 메뉴에 적힌 글자. */
  menu: number[];
  /** 휴대전화의 시각처럼 시안의 내용이 아닌 글자. */
  skip: number[];
  sample: number[];
  titles: number[][];
  pairs: { name: number[]; value: number[] }[];
  controls: {
    kind: (typeof controlKinds)[number];
    name: number[];
    value: number[];
    /** 글자가 없는 아이콘의 모양이나, 번호가 없는 글자. */
    label: string;
    hint: boolean;
    on: boolean;
    /** 표의 모든 행에 같은 자리로 되풀이되는지. */
    every: boolean;
    box: number[];
  }[];
  tables: {
    columns: { name: number[]; label: string; left: number; right: number }[];
    rows: { top: number; bottom: number }[];
  }[];
  bars: { box: number[]; until: number }[];
  /** 잘못 읽은 글자. */
  fixes: { n: number; text: string }[];
};

export const marksGuide = `첨부한 시안 한 화면에서 글자마다 무엇인지 고른다. 글자와 자리는 프로그램이 이미 읽어 아래에 '번호 글자 [왼쪽, 위, 폭, 높이]'로 적었다. 글자를 다시 적지 않고 번호로만 가리킨다. 보이는 대로만 고르고 짐작해 더하지 않는다. 고르지 않은 번호는 그냥 읽는 글이 된다. 자리는 모두 아래와 같은 픽셀이다. 번호가 여럿이면 3,5-9처럼 적고, 없으면 비운다.
popup: 다른 화면 위에 뜨는 창이면 true. menu: 왼쪽에 세로로 놓인 전체 메뉴의 번호. skip: 휴대전화의 시각·배터리처럼 화면의 내용이 아닌 번호. sample: 화면의 구성이 아니라 그때의 자료 때문에 보이는 것의 번호: 건수, 쪽 번호, 골라 두거나 등록해 둔 자료의 이름. 표 안의 값은 적지 않는다.
titles: 화면이나 구역의 제목마다 그 번호. pairs: 이름과 값이 짝으로 보이는 글(예: 회원명 아래 한서점)마다 '이름 번호;값 번호'. 입력칸의 이름은 적지 않는다.
controls: 누르거나 적거나 고를 수 있는 것 전부다. 맨 위와 맨 아래의 띠에 있는 것도 적는다. 하나마다 '종류;이름 번호;값 번호;왼쪽,위,폭,높이;표시;글자'로 적는다. 종류는 버튼, 탭, 입력칸, 선택상자, 체크박스, 라디오다. 이름은 버튼에 적힌 글이나 입력칸 옆이나 위의 이름, 값은 칸 안에 보이는 값이나 흐린 안내 글이다. 자리는 누르거나 적는 상자다. 표시는 값이 흐린 안내 글이면 안내, 골라 둔 탭과 체크된 것이면 켜짐, 표의 모든 행에 같은 자리로 되풀이되면 모든행이고 여럿이면 붙여 적는다. 모든행은 첫 행의 것만 적는다. 글자는 글자가 없는 아이콘이면 [달력]처럼 모양을, 번호가 없거나 한 번호에 다른 항목의 글자까지 섞여 있으면 보이는 글자를 적고, 나머지는 비운다. 예: '버튼;12;;40,80,60,24;;', '입력칸;5;6;40,20,200,30;안내;', '체크박스;;;10,200,16,16;모든행;'
tables: 열 이름이 있는 표다. columns는 왼쪽부터 열마다 '이름 번호;열의 왼쪽 끝;오른쪽 끝;번호가 없을 때의 이름'이다. 이름이 없거나 체크박스만 있는 열은 적지 않는다. rows는 자료가 있는 행마다 '위쪽 끝;아래쪽 끝'이다. 열 이름의 줄은 rows에 적지 않는다.
bars: 접고 펴는 버튼이 있는 구역 제목 띠마다 '왼쪽,위,폭,높이;접으면 함께 접히는 내용의 아래쪽 끝'.
fixes: 글자가 그림과 다른 글자로 잘못 읽혔을 때만 '번호;그림에 보이는 글자'. 띄어쓰기만 다르면 적지 않는다.`;

const list = (text = '') =>
  text.split(',').flatMap((part) => {
    const [, from, to] = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(part) ?? [];
    if (!from) return [];
    const count = Math.min(500, Math.max(0, Number(to ?? from) - Number(from)));
    return Array.from({ length: count + 1 }, (_, i) => Number(from) + i);
  });
const place = (text = '') => {
  const box = text.split(',').map(Number);
  return box.length === 4 && box.every(Number.isFinite) ? box : [];
};
/** 한 줄씩 적은 답을 푼다. 형식이 틀린 줄은 버린다. */
export function readMarks(answer: z.infer<typeof marksAnswer>): Marks {
  return {
    popup: answer.popup,
    menu: list(answer.menu),
    skip: list(answer.skip),
    sample: list(answer.sample),
    titles: answer.titles.map(list),
    pairs: answer.pairs.map((line) => {
      const [name, value] = line.split(';');
      return { name: list(name), value: list(value) };
    }),
    controls: answer.controls.flatMap((line) => {
      const [kind = '', name, value, box, flags = '', ...label] = line.split(';');
      const known = controlKinds.find((k) => k === kind.trim());
      if (!known) return [];
      return [
        {
          kind: known,
          name: list(name),
          value: list(value),
          label: label.join(';').trim(),
          hint: flags.includes('안내'),
          on: flags.includes('켜짐'),
          every: flags.includes('모든행'),
          box: place(box),
        },
      ];
    }),
    tables: answer.tables.map((t) => ({
      columns: t.columns.map((line) => {
        const [name, left, right, label = ''] = line.split(';');
        return { name: list(name), label: label.trim(), left: Number(left), right: Number(right) };
      }),
      rows: t.rows.map((line) => {
        const [top, bottom] = line.split(';');
        return { top: Number(top), bottom: Number(bottom) };
      }),
    })),
    bars: answer.bars.map((line) => {
      const [box, until] = line.split(';');
      return { box: place(box), until: Number(until) || 0 };
    }),
    fixes: answer.fixes.flatMap((line) => {
      const [, n, text] = /^\s*(\d+)\s*;(.*)$/.exec(line) ?? [];
      return n && text?.trim() ? [{ n: Number(n), text: text.trim() }] : [];
    }),
  };
}

const middle = ([x, y, w, h]: Box) => ({ x: x + w / 2, y: y + h / 2 });
const inside = (p: { x: number; y: number }, [x, y, w, h]: Box, room = 0) =>
  p.x >= x - room && p.x <= x + w + room && p.y >= y - room && p.y <= y + h + room;
const around = (boxes: Box[]): Box => {
  const left = Math.min(...boxes.map((b) => b[0]));
  const top = Math.min(...boxes.map((b) => b[1]));
  return [
    left,
    top,
    Math.max(...boxes.map((b) => b[0] + b[2])) - left,
    Math.max(...boxes.map((b) => b[1] + b[3])) - top,
  ];
};
/** 같은 줄에 놓였는지. */
const level = (a: Box, b: Box) =>
  Math.abs(middle(a).y - middle(b).y) < Math.max(4, Math.min(a[3], b[3]) * 0.6);
type Piece = { text: string; box: Box };
/** 위에서 아래, 왼쪽에서 오른쪽으로 읽은 글. 줄이 바뀌면 between으로 잇는다. */
function reading(pieces: Piece[], between: string) {
  const lines: Piece[][] = [];
  for (const p of [...pieces].sort((a, b) => a.box[1] - b.box[1])) {
    const line = lines.find((l) => level(l[0]!.box, p.box));
    if (line) line.push(p);
    else lines.push([p]);
  }
  return lines
    .map((l) =>
      l
        .sort((a, b) => a.box[0] - b.box[0])
        .map((p) => p.text)
        .join(' ')
    )
    .join(between);
}

/** 물음에 적는 글자 목록. scale은 AI가 보는 그림의 배율이다. */
export const textList = ({ texts }: ReadPicture, scale: number) =>
  texts
    .map(({ text, box }, i) => `${i} ${text} [${box.map((n) => Math.round(n * scale)).join(',')}]`)
    .join('\n');

/** AI가 고른 번호를 항목과 자리로 바꾼다. 없는 번호와 그림 밖의 자리는 버린다. */
export function placeMarks(
  view: string,
  read: ReadPicture,
  marks: Marks,
  scale: number
): { items: Item[]; layout: ViewLayout } {
  const height = Math.round(read.pieces.reduce((a, b) => a + b, 0));
  const fixed = new Map(marks.fixes.map((f) => [f.n, f.text.trim()]));
  const texts = read.texts.map((t, i) => ({ ...t, text: fixed.get(i) || t.text }));
  const used = new Set<number>();
  /** 적는 칸의 이름으로 쓴 번호. 기간의 시작과 끝처럼 한 이름에 칸이 둘이면 함께 쓴다. */
  const labels = new Set<number>();
  /** 아직 쓰지 않은 번호만 가져간다. share면 다른 항목과 함께 쓰는 번호다. */
  const take = (chosen: number[], share = false) =>
    [...new Set(chosen)].flatMap((n) => {
      if (!texts[n] || (used.has(n) && !share)) return [];
      used.add(n);
      return [texts[n]];
    });
  const real = (box: number[]): Box | undefined => {
    if (box.length !== 4) return undefined;
    const [x, y, w, h] = box.map((n) => n / scale) as Box;
    const left = Math.max(0, x);
    const top = Math.max(0, y);
    const wide = Math.min(read.width, x + w) - left;
    const high = Math.min(height, y + h) - top;
    return wide >= 4 && high >= 4 ? [left, top, wide, high] : undefined;
  };
  type Placed = Omit<Item, 'id'> & {
    box: Box;
    valueBox?: Box;
    nameBox?: Box;
    hint?: boolean;
    on?: boolean;
    head?: boolean;
  };
  const placed: Placed[] = [];
  const sampled = new Set(marks.sample);
  const plain = { value: '', sample: false, rows: [] as string[] };

  const menu = take(marks.menu).map(({ text, box }) => ({ text, box }));
  take(marks.skip);

  const tables = marks.tables.flatMap((t) => {
    const columns = t.columns
      .map((c) => ({ ...c, left: c.left / scale, right: c.right / scale, names: take(c.name) }))
      .filter((c) => c.right > c.left && (c.names.length || c.label.trim()))
      .sort((a, b) => a.left - b.left);
    const rows = t.rows
      .map((r) => ({ top: Math.round(r.top / scale), bottom: Math.round(r.bottom / scale) }))
      .filter((r) => r.bottom - r.top > 6)
      .sort((a, b) => a.top - b.top);
    if (!columns.length) return [];
    // 열 사이의 빈틈과 겹침은 가운데에서 나눈다.
    for (const [i, c] of columns.entries()) {
      const next = columns[i + 1];
      if (next) c.right = next.left = (c.right + next.left) / 2;
    }
    for (const [i, r] of rows.entries()) {
      const next = rows[i + 1];
      if (next) r.bottom = next.top = Math.round((r.bottom + next.top) / 2);
    }
    const names = columns.flatMap((c) => c.names.map((n) => n.box));
    const first = rows[0]?.top;
    const top = Math.min(names.length ? around(names)[1] - 4 : (first ?? 0), first ?? Infinity);
    return [{ columns, rows, top: Math.max(0, Math.round(top)) }];
  });
  type Table = (typeof tables)[number];
  /** 자리가 어느 표의 몇 번째 행인지. */
  const rowAt = (p: { x: number; y: number }) => {
    for (const table of tables) {
      const [left, right] = [table.columns[0]!.left - 60, table.columns.at(-1)!.right + 60];
      const row = table.rows.findIndex((r) => p.y >= r.top && p.y < r.bottom);
      if (row >= 0 && p.x > left && p.x < right) return { table, row };
    }
    return undefined;
  };
  const columnAt = ({ columns }: Table, x: number) => {
    const at = columns.findIndex((c) => x < c.right);
    return at < 0 ? columns.length - 1 : at;
  };

  type Repeated = { item: Placed; boxes: (Box | null)[]; on: boolean[]; picks: boolean };
  const repeated = new Map<Table, Repeated[]>();
  for (const c of marks.controls) {
    const label = c.label.trim();
    const field = c.kind === '입력칸' || c.kind === '선택상자';
    const names = take(c.name, !!label || (field && c.name.every((n) => labels.has(n))));
    if (field) c.name.forEach((n) => labels.add(n));
    const values = take(c.value);
    const words = around([...names, ...values].map((t) => t.box));
    const given = real(c.box);
    // 상자가 자기 글자를 벗어났으면 글자의 자리를 믿는다.
    const own = c.kind === '버튼' || c.kind === '탭' ? names : values;
    const box =
      given && (label || own.every((t) => inside(middle(t.box), given, 6)))
        ? given
        : own.length
          ? around(own.map((t) => t.box))
          : (given ?? (names.length ? words : undefined));
    if (!box) continue;
    const check = c.kind === '체크박스' || c.kind === '라디오';
    const item: Placed = {
      ...plain,
      kind: c.kind,
      text: label || reading(names, ' ') || (check ? `[${c.kind}]` : ''),
      value: check ? (c.on ? '체크됨' : '') : reading(values, '\n'),
      sample: c.name.some((n) => sampled.has(n)),
      box,
      hint: c.hint,
      on: c.on,
      ...(values.length && { valueBox: around(values.map((t) => t.box)) }),
    };
    const nameBox = names.length ? around(names.map((t) => t.box)) : undefined;
    if (nameBox && !label && own !== names && !inside(middle(nameBox), box)) item.nameBox = nameBox;
    const at = rowAt(middle(box));
    if (!at) {
      const over = tables.find(
        (t) =>
          t.rows[0] &&
          middle(box).y >= t.top &&
          middle(box).y < t.rows[0].top &&
          middle(box).x < t.columns[0]!.right
      );
      placed.push({ ...item, head: check && !!over });
      continue;
    }
    const inRows = repeated.get(at.table) ?? [];
    repeated.set(at.table, inRows);
    const relative: Box = [box[0], box[1] - at.table.rows[at.row]!.top, box[2], box[3]];
    const column = at.table.columns[columnAt(at.table, middle(box).x)]!;
    // 이름 없이 첫 열에 있는 체크박스는 그 행을 고르는 것이다. 나머지는 행마다 따로 적거나 고르는 칸이다.
    const picks = check && !names.length && !label && middle(box).x < at.table.columns[0]!.right;
    if (field || (check && !picks)) {
      const lone = (row: number, value: string) =>
        inRows.push({
          item: {
            ...item,
            text: item.text || column.label.trim() || reading(column.names, ' '),
            value,
            box: [relative[0], at.table.rows[row]!.top + relative[1], relative[2], relative[3]],
            ...(row !== at.row && { valueBox: undefined }),
          },
          boxes: at.table.rows.map((_, i) => (i === row ? relative : null)),
          on: [],
          picks: false,
        });
      lone(at.row, item.value);
      // 모든 행에 되풀이되는 칸의 값은 그 행의 같은 자리에 적힌 글자다.
      if (c.every)
        at.table.rows.forEach((r, row) => {
          if (row === at.row) return;
          const place: Box = [relative[0], r.top + relative[1], relative[2], relative[3]];
          const own = texts.flatMap((t, i) => {
            if (used.has(i) || !inside(middle(t.box), place, 2)) return [];
            used.add(i);
            return [t];
          });
          lone(row, check ? item.value : reading(own, '\n'));
        });
      continue;
    }
    const same = inRows.find(
      (r) =>
        !r.boxes[at.row] &&
        r.item.kind === item.kind &&
        r.picks === picks &&
        (check || r.item.text === item.text) &&
        Math.abs(r.item.box[0] - box[0]) < 14
    );
    if (same) {
      same.boxes[at.row] = relative;
      same.on[at.row] = c.on;
    } else {
      const boxes = at.table.rows.map((): Box | null => (c.every ? relative : null));
      boxes[at.row] = relative;
      inRows.push({ item, boxes, on: boxes.map((_, i) => i === at.row && c.on), picks });
      // 다른 행에 같은 자리로 적힌 글자는 이 항목의 이름이지 칸의 값이 아니다.
      if (c.every)
        texts.forEach((t, i) => {
          const other = used.has(i) ? undefined : rowAt(middle(t.box));
          if (other?.table !== at.table) return;
          const top = at.table.rows[other.row]!.top;
          if (inside(middle(t.box), [relative[0], top + relative[1], relative[2], relative[3]], 4))
            used.add(i);
        });
    }
  }

  const cells = tables.map((table) => {
    const found = table.rows.map(() => table.columns.map((): Piece[] => []));
    texts.forEach((t, i) => {
      const at = used.has(i) ? undefined : rowAt(middle(t.box));
      if (at?.table !== table) return;
      const from = columnAt(table, t.box[0] + 1);
      const to = columnAt(table, t.box[0] + t.box[2] - 1);
      used.add(i);
      const alone = columnAt(table, middle(t.box).x);
      if (from === to || t.words.length < 2) {
        found[at.row]![alone]!.push(t);
        return;
      }
      // 이웃한 칸의 글자를 한 줄로 읽었으면 낱말마다 자기 칸에 둔다.
      for (const w of t.words)
        found[at.row]![columnAt(table, w.x + w.w / 2)]!.push({
          text: w.text,
          box: [w.x, t.box[1], w.w, t.box[3]],
        });
    });
    return found;
  });

  for (const title of marks.titles) {
    const own = take(title);
    if (own.length)
      placed.push({
        ...plain,
        kind: '제목',
        text: reading(own, ' '),
        box: around(own.map((t) => t.box)),
      });
  }
  for (const p of marks.pairs) {
    const [names, values] = [take(p.name), take(p.value)];
    const both = [...names, ...values];
    if (!both.length) continue;
    placed.push({
      ...plain,
      kind: '글',
      text: reading(names, ' '),
      value: reading(values, '\n'),
      sample: [...p.name, ...p.value].some((n) => sampled.has(n)),
      box: around((names.length ? names : values).map((t) => t.box)),
      ...(names.length && values.length && { valueBox: around(values.map((t) => t.box)) }),
    });
  }
  texts.forEach((t, i) => {
    if (!used.has(i) && /[\p{L}\p{N}]/u.test(t.text))
      placed.push({ ...plain, kind: '글', text: t.text, box: t.box, sample: sampled.has(i) });
  });

  const items: Item[] = [];
  const picture: ViewPicture = {
    width: read.width,
    pieces: read.pieces,
    at: {},
    tables: [],
    bars: marks.bars.flatMap((b) => {
      const box = real(b.box);
      return box ? [{ box, until: Math.min(height, Math.round(b.until / scale)) }] : [];
    }),
    menu,
    covers: [],
    changed: [],
  };
  const lines: ViewLayout['lines'] = [];
  const share = (n: number) => Math.round((n / read.width) * 100);
  const add = ({ box, valueBox, nameBox, hint = false, on = false, head: _, ...item }: Placed) => {
    const id = `${view}.${items.length + 1}`;
    items.push({ ...item, id });
    picture.at[id] = {
      box,
      ...(valueBox && { value: valueBox }),
      ...(nameBox && { name: nameBox }),
    };
    const look: ViewLayout['lines'][number]['cells'][number]['look'] =
      item.kind === '탭' ? (on ? '켜짐' : '꺼짐') : item.kind === '버튼' ? '테두리 버튼' : '보통';
    const tall = item.kind === '입력칸' && box[3] > 64;
    return { item: id, x: share(box[0]), w: Math.max(1, share(box[2])), look, hint, tall };
  };
  type Block = { y: number; x: number; box: Box; add: () => void };
  const blocks: Block[] = placed
    .filter((p) => !p.head)
    .map((p) => ({
      y: middle(p.box).y,
      x: p.box[0],
      box: p.box,
      add: () => {
        const last = lines.at(-1);
        const before = last && !last.table && picture.at[last.cells[0]!.item]!.box;
        const cell = add(p);
        if (before && level(before, p.box)) last.cells.push(cell);
        else lines.push({ box: '본문', table: false, cells: [cell] });
      },
    }));
  tables.forEach((table, t) => {
    const top = table.top;
    blocks.push({
      y: top,
      x: table.columns[0]!.left,
      box: [table.columns[0]!.left, top, 1, 1],
      add: () => {
        const heads = placed.filter((p) => p.head && middle(p.box).y >= top).slice(0, 1);
        const own = repeated.get(table) ?? [];
        const row = heads.map(add);
        const controls = own.map((r) => {
          const cell = add({ ...r.item, ...(r.item.kind === '버튼' && { inRow: true }) });
          row.push(cell);
          return { item: cell.item, boxes: r.boxes, ...(r.picks && { on: r.on }) };
        });
        const columns = table.columns.map((c, i): Column => {
          const rows = cells[t]!.map((r) => reading(r[i]!, '\n'));
          const boxes = cells[t]!.flatMap((r) =>
            r[i]!.length ? [around(r[i]!.map((p) => p.box))] : []
          );
          const names = c.names.map((n) => n.box);
          const cell = add({
            ...plain,
            kind: '표의 열',
            text: c.label.trim() || reading(c.names, ' '),
            value: rows[0] ?? '',
            rows,
            box: names.length ? around(names) : [c.left, top, c.right - c.left, 14],
          });
          row.push(cell);
          const centre = (c.left + c.right) / 2;
          const seen = boxes.length ? boxes : names;
          // 길이가 다른 글자들의 가운데가 모이면 가운데 맞춤이고, 왼쪽 끝이 모이면 왼쪽 맞춤이다.
          const spread = (list: number[]) => Math.max(...list) - Math.min(...list);
          const middles = seen.map((b) => middle(b).x);
          const lefts = seen.map((b) => b[0]);
          const center =
            seen.length > 1 && spread(lefts) > 3
              ? spread(middles) < spread(lefts)
              : !!middles[0] && Math.abs(middles[0] - centre) < Math.max(3, lefts[0]! - c.left) / 2;
          return {
            item: cell.item,
            left: c.left,
            right: c.right,
            pad: Math.max(0, Math.min(...lefts, c.right) - c.left),
            center,
          };
        });
        lines.push({ box: '본문', table: true, cells: row });
        picture.tables.push({ top, rows: table.rows, columns, controls });
      },
    });
  });
  blocks.sort((a, b) => (level(a.box, b.box) ? a.x - b.x : a.y - b.y));
  blocks.forEach((b) => b.add());
  return { items, layout: { popup: marks.popup, lines, picture } };
}
