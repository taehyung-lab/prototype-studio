import { z } from 'zod';
import type { Demo, Note, NoteText, Screen, Table } from './demo';

/**
 * 시연에 둘 수 있는 항목의 목록과 대조. 항목은 시안에서 읽은 것(a1i1.3)과
 * 글이 화면에 두라고 직접 말한 것(n4.1)뿐이다. 화면의 칸·열·버튼은 이 번호를 달고, 앱이 양쪽을 맞춰 본다.
 */
export const itemKinds = [
  '제목',
  '글',
  '입력칸',
  '선택상자',
  '체크박스',
  '라디오',
  '버튼',
  '표의 열',
  '탭',
] as const;
const kind = z.enum(itemKinds);
export const readItem = z.object({
  kind,
  text: z.string(),
  /** 안에 보이는 값이나 흐린 안내 글자. */
  value: z.string(),
  /** 화면의 구성이 아니라 그때의 자료 때문에 보이는 것. 건수, 쪽 번호, 골라 둔 값. */
  sample: z.boolean(),
  /** 표의 열이면 보이는 행의 값을 위에서부터. 같은 표의 열끼리 순서와 수가 같다. */
  rows: z.array(z.string()),
});
/** 글이 화면에 두라고 한 항목. text가 비면 replaces를 없애기만 한다. */
export const addition = z.object({
  kind,
  text: z.string(),
  /** 둘 곳. 시안 번호이거나, 화면 전체면 화면 id. */
  places: z.array(z.string()),
  /** 이 항목이 대신하는 시안 항목의 이름. 없으면 빈 글자. */
  replaces: z.string(),
  /** 글이 바꾸려는 지금의 조작에 쓰이는 항목의 이름. 이 항목이 모두 있는 시안에만 적용한다. */
  uses: z.array(z.string()),
  /** 그렇게 말한 자료의 글을 그대로 옮긴 것. */
  quote: z.string(),
});
/** 행을 읽기 전에 만든 버전에는 rows가 없다. */
export type Item = Omit<z.infer<typeof readItem>, 'rows'> & { id: string; rows?: string[] };
export type Addition = z.infer<typeof addition>;

/** 화면에서 읽은 것. from은 달아 둔 항목 번호다. */
export const groups = {
  입력칸: '입력',
  선택상자: '선택상자',
  체크박스: '고르기',
  라디오: '고르기',
  버튼: '누르기',
  탭: '누르기',
  '표의 열': '열',
} as const;
export type Group = (typeof groups)[keyof typeof groups];
export type Seen = {
  controls: { from: string; name: string; group: Group }[];
  texts: string[];
  /** 선택지, 흐린 안내 글, 상태 표시. 자료의 값일 수도 있어 없는 글이어도 문제로 단정하지 않는다. */
  hints: string[];
  /** 입력칸에 들어 있는 값과 골라 둔 선택지. */
  values?: string[];
};

/** 띄어쓰기와 기호를 뺀 글자. 시안의 '이름 *'과 화면의 '이름'을 같게 본다. */
const letters = (text: string) => text.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '');
/** 자료에 그 글이 있는지. 줄바꿈과 띄어쓰기는 따지지 않는다. */
export const quoted = (quote: string, source: string) =>
  letters(quote).length > 1 && letters(source).includes(letters(quote));

/** 화면이 보여 줄 수 있는 상태. 시안이 있으면 시안 한 장이 상태 하나이고, 없으면 화면 자신이다. */
export const viewsOf = (s: Screen) => (s.from.length ? s.from : [s.id]);

/** 한 상태에 있어야 하고, 이것 말고는 있으면 안 되는 항목. */
export function viewItems(
  { screens, items, notes }: Pick<Demo, 'screens' | 'items'> & { notes: Note[] },
  view: string
): Item[] {
  const screen = screens.find((s) => viewsOf(s).includes(view));
  const added = notes.flatMap((n) =>
    n.adds.flatMap((a, i) =>
      a.places.some((p) => p === view || p === screen?.id)
        ? [{ ...a, id: `${n.id}.${i + 1}`, value: '', sample: false }]
        : []
    )
  );
  const gone = new Set(added.map((a) => letters(a.replaces)).filter(Boolean));
  return [
    ...(items[view] ?? []).filter((x) => !gone.has(letters(x.text))),
    ...added.flatMap(({ id, kind, text, value, sample }) =>
      text ? [{ id, kind, text, value, sample }] : []
    ),
  ];
}

/** 시안과 시안에서 읽은 항목. */
export type Drawn = Pick<Demo, 'screens' | 'items'>;
/**
 * 자료에 없는 글을 근거로 댄 항목을 뺀다. 시안이 있는 곳은 합의한 내용만 바꿀 수 있고,
 * 글이 말한 지금의 조작이 바로 그 시안에 있어야 한다. 같은 화면의 다른 시안에 있는 것으로는 부족하다.
 */
export function soundAdds<T extends NoteText>(note: T, source: string, drawn: Drawn): T {
  const lost: string[] = [];
  const adds = note.adds.flatMap((a) => {
    if (!quoted(a.quote, source)) {
      lost.push(a.text || a.replaces);
      return [];
    }
    const fits = (view: string) => {
      const has = drawn.items[view] ?? [];
      // '확인 버튼'은 '확인'으로 본다. [돋보기]처럼 모양만 적은 항목은 이름이 아니다.
      const there = (name: string) =>
        has.some((x) => {
          const text = /^\[.*\]$/.test(x.text.trim()) ? '' : letters(x.text);
          return letters(name) === letters(x.kind) || (!!text && letters(name).startsWith(text));
        });
      return !has.length || (note.status === '합의' && a.uses.every(there));
    };
    const places = a.places.flatMap((place) => {
      const screen = drawn.screens.find((s) => s.id === place);
      if (!screen)
        return drawn.screens.some((s) => s.from.includes(place)) && fits(place) ? [place] : [];
      // 화면 전체에 두는 항목은 그대로, 지금의 조작을 바꾸는 항목은 그 조작이 있는 시안에만 둔다.
      const views = viewsOf(screen).filter(fits);
      return a.uses.length && screen.from.length ? views : views.length ? [place] : [];
    });
    return places.length ? [{ ...a, places: [...new Set(places)] }] : [];
  });
  return { ...note, adds, ...(lost.length && { lost }) };
}

const same = (name: string, item: Item) => {
  const [a, b] = [letters(name), letters(item.text)];
  // 글자가 없는 항목과 [돋보기]처럼 모양만 적은 항목은 종류로만 맞춘다.
  if (!b || /^\[.*\]$/.test(item.text.trim())) return true;
  return a === b || a === letters(item.value) || (!!a && (a.startsWith(b) || b.startsWith(a)));
};
const label = (x: Pick<Item, 'kind' | 'text'>) => x.kind + (x.text ? ' ' + x.text : '');

/** 이름이 아니라 자료의 값인 항목. 값으로 맞춰 보고, 번호를 달았는지는 보지 않는다. 입력칸은 언제나 화면의 구성이다. */
const depends = (x: Item) => x.sample && !['입력칸', '선택상자', '탭'].includes(x.kind);
/** 시안의 값이 화면에 없다는 알림의 첫머리. */
export const valueGone = '시안의 값이 보이지 않음';
/** 시안에 적힌 값 가운데 화면에 보이지 않는 것. 건수와 쪽 번호는 실제 수를 보이므로 숫자는 보지 않는다. */
function missingValues(seen: Seen, items: Item[]) {
  const shown = letters(
    [
      ...seen.texts,
      ...seen.hints,
      ...(seen.values ?? []),
      ...seen.controls.map((c) => c.name),
    ].join(' ')
  );
  const there = (value: string) => shown.includes(letters(value));
  const count = (x: Item) => x.kind === '글' && /^[\d,\s]*$/.test(x.value);
  return items.flatMap((x) => [
    ...(depends(x) && (x.text.match(/\p{L}{2,}/gu) ?? []).some((w) => !there(w)) ? [x.text] : []),
    ...(x.kind === '표의 열' && x.rows?.length ? x.rows : count(x) ? [] : [x.value]).filter(
      (v) => !there(v)
    ),
  ]);
}

/** 자료 어디에도 없는 낱말이 들어 있는지. 숫자와 기호는 보지 않는다. source는 letters를 거친 글이다. */
const madeUp = (text: string, source: string) =>
  text.split(/[^\p{L}]+/u).some((w) => w.length > 1 && !source.includes(letters(w)));
/** 자료에 없는 글만 고른다. */
export const unknownTexts = (texts: string[], known: string) => {
  const source = letters(known);
  return [...new Set(texts.map((t) => t.trim()))].filter((t) => madeUp(t, source));
};

/** 항목 하나에서 읽은 글과 값. */
export const textsOf = (x: Item) => [x.text, x.value, ...(x.rows ?? [])];
/**
 * 공통 자료에서 시안과 글에 없는 값을 비운다. 값을 지어내지 말라고 부탁하는 대신 앱이 대조한다.
 * 화면에 보이지 않는 id와 표끼리 잇는 값, 참거짓은 자료에 없어도 된다.
 */
export function soundTables(tables: Table[], source: string, items: Demo['items']) {
  const said = [source, ...Object.values(items).flat().flatMap(textsOf)].map(letters).join('\n');
  const ids = new Set(tables.flatMap((t) => t.rows.map((r) => r[0])));
  const links = (cell: string) => cell.split(/[\s,|;]+/).every((x) => ids.has(x));
  const blanked = new Set<string>();
  const sound = (cell: string) => {
    const text = letters(cell);
    if (text.length < 2 || /^(true|false)$/i.test(text) || links(cell) || said.includes(text))
      return cell;
    blanked.add(cell);
    return '';
  };
  return {
    tables: tables.map((t) => ({
      ...t,
      rows: t.rows.map(([id, ...cells]) => [id!, ...cells.map(sound)]),
    })),
    blanked: [...blanked],
  };
}

/** 화면 한 상태를 항목 목록과 양쪽으로 맞춰 본다. known은 자료의 모든 글이다. */
export function compareView(seen: Seen, items: Item[], known: string): string[] {
  const found: string[] = [];
  const shown = new Set<string>();
  for (const c of seen.controls) {
    const item = items.find((x) => x.id === c.from);
    const group = item && groups[item.kind as keyof typeof groups];
    if (!item) found.push(`자료에 없는 항목: ${c.group} ${c.name}`);
    else if (group && group !== c.group)
      found.push(`시안과 종류가 다름: ${label(item)}(${item.id})이 ${c.group}(으)로 되어 있음`);
    else if (!same(c.name, item))
      found.push(`시안과 이름이 다름: ${c.name} (${item.id}은 ${label(item)})`);
    else shown.add(item.id);
  }
  const text = letters([...seen.texts, ...seen.controls.map((c) => c.name)].join(' '));
  for (const x of items)
    // 이름이 없는 열은 화면에서도 이름이 없어 찾을 수 없다. 그 열의 값은 아래에서 본다.
    if (
      !depends(x) &&
      !(x.kind === '표의 열' && !letters(x.text)) &&
      (x.kind in groups ? !shown.has(x.id) : !text.includes(letters(x.text)))
    )
      found.push(`빠진 항목: ${label(x)} (${x.id})`);
  const values = [...new Set(missingValues(seen, items))];
  if (values.length)
    found.push(
      `${valueGone}: ${values.slice(0, 12).join(', ')}${values.length > 12 ? ` 외 ${values.length - 12}개` : ''}`
    );
  const source = letters(known + ' ' + items.flatMap(textsOf).join(' '));
  // 앞부분이 같으면 같은 항목으로 보므로, 버튼 이름에 덧붙인 뜻은 여기서 드러난다.
  // 모양만 적은 아이콘은 시안에 이름이 없으니 빼고 본다.
  const named = seen.controls.filter((c) => {
    const item = c.group === '누르기' && items.find((x) => x.id === c.from);
    return item && shown.has(item.id) && letters(item.text) && !/^\[.*\]$/.test(item.text.trim());
  });
  for (const t of [...seen.texts, ...named.map((c) => c.name)])
    if (madeUp(t, source)) found.push(`자료에 없는 글: ${t.trim().slice(0, 60)}`);
  return [...new Set(found)];
}
