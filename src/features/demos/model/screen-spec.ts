import { z } from 'zod';
import type { ViewPicture } from './drawn-view';
import { editPicture } from './edit-picture';
import { readItem, type Item } from './source';

/**
 * 화면의 설계서. AI는 시안의 배치와 항목이 하는 일을 근거와 함께 적기만 하고, 화면은 앱이 이대로 그린다(paint-screen.ts).
 * 여기서 근거를 원문과 대조한다. 자료로 알 수 없거나 근거가 없는 것은 실행하지 않고 물음으로 남긴다.
 */
const look = z.enum(['보통', '진한 버튼', '테두리 버튼', '글자 버튼', '흐림', '꺼짐', '켜짐']);
const box = z.enum(['머리띠', '바닥띠', '제목띠', '본문']);
/** 시안 한 장에서 읽은 항목과 그 자리. 항목을 줄 안에 적으므로 배치에서 빠지거나 두 번 놓일 수 없다. */
export const readView = z.object({
  /** 다른 화면 위에 뜨는 창인지. */
  popup: z.boolean(),
  lines: z.array(
    z.object({
      box,
      /** 표이면 cells가 열과 행마다 반복되는 체크박스·버튼이다. */
      table: z.boolean(),
      cells: z.array(
        readItem.extend({
          /** 왼쪽 끝과 폭. 내용 영역의 폭이 100이다. */
          x: z.number(),
          w: z.number(),
          look,
          /** value가 실제 값이 아니라 흐린 안내 글인지. */
          hint: z.boolean(),
          /** 여러 줄을 쓰는 입력칸인지. */
          tall: z.boolean(),
        })
      ),
    })
  ),
});
type Place = {
  item: string;
  x: number;
  w: number;
  look: z.infer<typeof look>;
  hint: boolean;
  tall: boolean;
};
export type ViewLayout = {
  popup: boolean;
  lines: { box: z.infer<typeof box>; table: boolean; cells: Place[] }[];
  /** 시안 그림을 그대로 화면으로 쓸 때의 자리. 없으면 lines대로 그린다. */
  picture?: ViewPicture;
};

export const doings = [
  '화면 열기',
  '닫기',
  '검색',
  '초기화',
  '검색어 추가',
  '기간 고르기',
  '쪽 이동',
  '정렬',
  '선택한 행 바꾸기',
  '저장',
  '삭제',
  '값 바꾸기',
  '복사',
  '접고 펴기',
  '달력 열기',
  '파일 올리기',
  '파일 내려받기',
  '맨 위로',
  '맨 아래로',
  '정해야 함',
] as const;
/** ref는 근거의 번호, quote는 그 글의 이어진 한 부분을 그대로 옮긴 것이다. */
const evidence = { ref: z.string(), quote: z.string() };
export const action = z.object({
  items: z.array(z.string()),
  do: z.enum(doings),
  /** 열거나 끝난 뒤에 갈 시안. */
  to: z.string(),
  /** 이 일로 바뀌는 값. value가 비면 사람이 고른 값이다. */
  sets: z.array(z.object({ field: z.string(), value: z.string(), ...evidence })),
  basis: z.enum(['이름', '시안', '글', '없음']),
  ...evidence,
  question: z.string(),
});
/** 검색 영역의 칸이 목록을 어떻게 거르는지. */
export const condition = z.object({
  view: z.string(),
  kind: z.enum(['검색어', '같은 값', '기간', '정렬 기준', '바꿀 값']),
  /** 검색어와 기간은 [무엇을 고르는 선택상자, 입력칸]처럼 함께 쓰는 칸을 모두 적는다. */
  items: z.array(z.string()),
  /** 견줄 항목. 선택상자가 고르면 비운다. */
  field: z.string(),
});
export const actionsAnswer = z.object({
  actions: z.array(action),
  conditions: z.array(condition),
});
/** 시안의 표와 입력칸이 어떤 대상인지. 같은 대상이면 of가 같다. */
export const holdsAnswer = z.object({
  lists: z.array(z.object({ view: z.string(), of: z.string(), items: z.array(z.string()) })),
  forms: z.array(
    z.object({ view: z.string(), of: z.string(), mode: z.enum(['등록', '조회', '수정']) })
  ),
});
const agreedPart = {
  /** 저장할 때 같은 것이 있으면 막는 항목들. */
  unique: z.array(z.object({ view: z.string(), fields: z.array(z.string()), ...evidence })),
  /** 글이 정했지만 버튼이나 저장으로 움직일 수 없는 규칙. */
  waiting: z.array(z.object({ rule: z.string(), ...evidence })),
  /** 글이 적어 준 선택지. 시안에는 고른 값 하나만 보인다. */
  choices: z.array(z.object({ item: z.string(), values: z.array(z.string()), ref: z.string() })),
  /** 검색 입력칸에서 Enter를 누르면 검색하는지. */
  enter: z.boolean(),
  notes: z.array(
    z.object({
      note: z.string(),
      /** 이 내용이 이루어지는 항목. 그 항목의 일이 정해지지 않았으면 들어간 것이 아니다. */
      items: z.array(z.string()),
      state: z.enum(['설계서에 있음', '일부만', '정해야 함', '다른 화면의 일']),
      question: z.string(),
    })
  ),
};
export const agreedAnswer = z.object(agreedPart);
/** 있는 설계서에서 바뀌는 것만. redo에 적은 부분은 전체를 다시 적은 것이다. */
export const specEdits = z.object({
  actions: z.array(action),
  conditions: z.array(condition),
  ...agreedPart,
  redo: z.array(z.enum(['conditions', 'unique', 'waiting', 'choices', 'enter'])),
  /** 시안에서 읽은 글자를 고친다. from이 있는 이름과 값에서 그 글자만 to로 바꾼다. */
  texts: z.array(z.object({ item: z.string(), from: z.string(), to: z.string() })),
  /** 항목을 같은 시안의 다른 항목 바로 뒤로 옮기거나 모양을 바꾼다. */
  places: z.array(z.object({ item: z.string(), after: z.string(), look })),
});
export type SpecEdits = z.infer<typeof specEdits>;
export type Action = z.infer<typeof action>;
export type Condition = z.infer<typeof condition>;
export type Holds = z.infer<typeof holdsAnswer>;
export type Question = { items: string[]; question: string };
/** 묶음 하나의 설계서. 검사를 거친 것만 저장한다. */
export type ScreenSpec = {
  actions: Action[];
  conditions: Condition[];
  questions: Question[];
} & Pick<z.infer<typeof agreedAnswer>, 'unique' | 'waiting' | 'choices' | 'enter'>;
export type Row = Record<string, string>;

/**
 * 항목의 글자를 다루는 규칙. 설계서를 검사하는 서버와 화면을 그리는 문서가 같은 규칙을 쓴다.
 * 문서에는 이 함수의 글자가 그대로 들어가므로 바깥의 것을 쓰지 않는다.
 */
export function itemText() {
  const letters = (text: string) => text.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '');
  /** 저장할 때 쓰는 항목의 이름. '회원 *'과 '회원'을 같게 본다. */
  const nameOf = (text: string) =>
    text
      .replace(/\[[^\]]*\]|[*:]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  /** 한 칸의 글자를 이름과 값으로 나눈다. 줄마다 '번호 : 1'처럼 적혔거나, 이름과 값이 같은 수로 '/'로 나뉜 때만이다. */
  const split = (column: string, text: string): Record<string, string> => {
    const named: [string, string][] = [];
    for (const line of text.split('\n')) {
      const m = /^\s*-?\s*([^:\d]{1,20}?)\s*:\s*(.*)$/.exec(line);
      if (m) named.push([nameOf(m[1]!), m[2]!.trim()]);
      // 값이 길어 다음 줄로 이어진 것이다.
      else if (named.length) named.at(-1)![1] += '\n' + line.trim();
      else break;
    }
    if (named.length > 1) return Object.fromEntries(named);
    const names = nameOf(column)
      .split('/')
      .map((s) => s.trim());
    const values = text.split(/\s\/\s+/).map((s) => s.trim());
    return names.length > 1 && names.length === values.length
      ? Object.fromEntries(names.map((name, i) => [name, values[i]!]))
      : {};
  };
  /** '회차/기간'처럼 한 칸에 이름이 둘이면 각 이름으로도 찾을 수 있게 한다. */
  const alias = (values: Record<string, string>) => {
    const all = { ...values };
    for (const [name, value] of Object.entries(values))
      if (name.includes('/'))
        for (const part of name.split('/')) if (part.trim()) all[part.trim()] ??= value;
    return all;
  };
  return { letters, nameOf, split, alias };
}
const { letters, nameOf, split, alias } = itemText();

/** 시안에서 읽은 것을 항목과 자리로 나눈다. */
export function placeItems(view: string, read: z.infer<typeof readView>) {
  const items: Item[] = [];
  const lines = read.lines.map(({ box, table, cells }) => ({
    box,
    table,
    cells: cells.map(({ x, w, look, hint, tall, ...item }) => {
      const id = `${view}.${items.length + 1}`;
      items.push({ ...item, id });
      return { item: id, x, w, look, hint, tall };
    }),
  }));
  return { items, layout: { popup: read.popup, lines } satisfies ViewLayout };
}

/** 눌러서 무슨 일이 생기는지 정해야 하는 항목. */
export const pressable = (x: Item) => x.kind === '버튼' || x.kind === '탭';
/** 항목 번호의 앞부분을 화면 번호로 적은 답은 그 항목이 있는 화면으로 바로잡는다. 하나로 정해지지 않으면 빈 글자다. */
function viewNamed(items: Record<string, Item[]>, name: string): string {
  if (items[name]) return name;
  const near = Object.keys(items).filter((v) => items[v]!.some((x) => x.id.startsWith(name + '.')));
  return near.length === 1 ? near[0]! : '';
}
/** 표와 칸이 다루는 대상을 실제 화면과 맞춘다. 목록과 빈 칸이 함께 있는 화면에서 저장하면 그 목록에 새로 적는 것이다. */
export function soundHolds(holds: Holds, items: Record<string, Item[]>, actions: Action[]): Holds {
  const placed = <T extends { view: string }>(list: T[]) =>
    list.flatMap((x) => {
      const view = viewNamed(items, x.view);
      return view ? [{ ...x, view }] : [];
    });
  const lists = placed(holds.lists);
  const forms = placed(holds.forms);
  const saves = new Set(actions.flatMap((a) => (a.do === '저장' ? a.items : [])));
  for (const [view, here] of Object.entries(items)) {
    const list = lists.find((l) => l.view === view);
    const inputs = here.filter((x) => x.kind === '입력칸');
    if (
      list &&
      !forms.some((f) => f.view === view) &&
      here.some((x) => saves.has(x.id)) &&
      inputs.length &&
      inputs.every((x) => !x.value)
    )
      forms.push({ view, of: list.of, mode: '등록' });
  }
  // 목록의 행을 누르면 열리고 그 목록의 항목이 적힌 화면은 그 행을 보는 화면이다. 답에서 빠져도 앱이 안다.
  for (const list of lists)
    for (const { do: doing, to, items: of } of actions) {
      if (doing !== '화면 열기' || !items[to] || !of.some((id) => list.items.includes(id)))
        continue;
      if ([...lists, ...forms].some((x) => x.view === to)) continue;
      const columns = new Set(
        items[list.view]!.filter((x) => list.items.includes(x.id)).map((x) => nameOf(x.text))
      );
      const shared = items[to].filter(
        (x) => x.kind === '글' && x.value && columns.has(nameOf(x.text))
      );
      if (shared.length > 1) forms.push({ view: to, of: list.of, mode: '조회' });
    }
  return { lists, forms };
}
type Answered = z.infer<typeof actionsAnswer> &
  Pick<z.infer<typeof agreedAnswer>, 'unique' | 'waiting' | 'choices' | 'enter'>;
/**
 * 묶음의 설계서를 검사한다. items는 그 묶음의 시안마다의 항목, views는 갈 수 있는 모든 시안,
 * source는 번호마다의 원문이다. 고칠 수 없는 것은 버리지 않고 물음으로 돌린다.
 * before가 있으면 answer는 바뀐 것뿐이고, 나머지는 이미 검사한 것이라 그대로 둔다.
 */
export function soundSpec(
  answer: Answered,
  items: Record<string, Item[]>,
  holds: Holds,
  views: Set<string>,
  source: Record<string, string>,
  before?: ScreenSpec
): ScreenSpec {
  const questions: Question[] = [];
  const ask = (of: string[], question: string) => {
    const same = questions.find((q) => q.question === question);
    if (same) same.items = [...new Set([...same.items, ...of])];
    else questions.push({ items: of, question });
  };
  const proven = ({ ref, quote }: { ref: string; quote: string }) =>
    letters(quote).length > 3 && letters(source[ref] ?? '').includes(letters(quote));
  const all = Object.values(items).flat();
  const known = new Map(all.map((x) => [x.id, x]));
  const decided = new Set<string>();
  const undecided = (of: string[], question: string): Action => {
    ask(of, question);
    return {
      items: of,
      do: '정해야 함',
      to: '',
      sets: [],
      basis: '없음',
      ref: '',
      quote: '',
      question,
    };
  };
  const nameList = (of: string[]) =>
    [...new Set(of.map((id) => known.get(id)?.text || id))].slice(0, 3).join(', ');
  /** 받아들일 수 없는 답. 이미 움직이던 일이 있으면 지우지 않고 그대로 둔다. */
  const refuse = (a: Action, of: string[], question: string): Action[] => {
    const works = of.flatMap((id) => {
      const old = before?.actions.find((x) => x.items.includes(id));
      return old && old.do !== '정해야 함' ? [{ id, old }] : [];
    });
    works.forEach(({ id }) => decided.delete(id));
    const changed = works.filter(({ old }) => old.do !== a.do || (a.to && old.to !== a.to));
    if (changed.length)
      ask(
        changed.map((x) => x.id),
        `'${nameList(changed.map((x) => x.id))}'을(를) '${a.do}'(으)로 바꾸려 했지만 근거를 찾지 못해 전처럼 두었습니다. 무엇을 하나요?`
      );
    const rest = of.filter((id) => !works.some((x) => x.id === id));
    return rest.length ? [undecided(rest, question)] : [];
  };
  /** 그 항목이 있는 화면에 저장할 값을 적는 칸이 있는지. 저장할 대상이 없으면 undefined다. */
  const fillable = (of: string[]) => {
    const forms = holds.forms.filter((f) => items[f.view]?.some((x) => of.includes(x.id)));
    return forms.length
      ? forms.some((f) => items[f.view]!.some((x) => x.kind === '입력칸' || x.kind === '선택상자'))
      : undefined;
  };
  const actions = answer.actions.flatMap((given): Action[] => {
    // 적는 칸이 없는 화면에서 정해진 값을 저장하는 것은 보고 있는 대상의 값을 바꾸는 일이다.
    const turns =
      given.do === '저장' && fillable(given.items) === false && given.sets.some((s) => s.value);
    const a: Action = turns ? { ...given, do: '값 바꾸기' } : given;
    // 한 항목의 일은 한 번만 정한다. 먼저 적은 것을 쓴다.
    const of = a.items.filter((id) => known.has(id) && !decided.has(id));
    of.forEach((id) => decided.add(id));
    if (!of.length) return [];
    if (a.do === '정해야 함')
      return [undecided(of, a.question || `'${nameList(of)}'을(를) 누르면 무엇을 하나요?`)];
    if (a.basis === '글' && !proven(a))
      return refuse(
        a,
        of,
        `'${nameList(of)}'은(는) '${a.do}'로 보이지만 근거를 원문에서 찾지 못했습니다. 무엇을 하나요?`
      );
    const to = views.has(a.to) ? a.to : '';
    // 무엇을 저장하는지 모르면 눌러도 바뀌는 것이 없다. 움직이는 것처럼 두지 않고 묻는다.
    if (a.do === '저장' && !fillable(of))
      return refuse(
        a,
        of,
        a.question || `'${nameList(of)}'을(를) 누르면 어느 목록의 무엇이 저장되나요?`
      );
    if (a.do === '화면 열기' && !to)
      return refuse(a, of, a.question || `'${nameList(of)}'을(를) 누르면 어느 화면이 열리나요?`);
    // 행에 있는 버튼이 지금 보고 있는 화면을 열면 눌러도 바뀌는 것이 없다.
    if (a.do === '화면 열기') {
      const still = of.filter((id) => items[to]?.some((x) => x.id === id && x.inRow));
      if (still.length) {
        const rest = of.filter((id) => !still.includes(id));
        return [
          ...refuse(a, still, `'${nameList(still)}'을(를) 누르면 그 행에서 무엇이 바뀌나요?`),
          ...(rest.length ? [{ ...a, items: rest, to }] : []),
        ];
      }
    }
    // 정해 둔 값은 그 값이 원문에 있을 때만 쓴다.
    const sets = a.sets.filter((s) => {
      if (!nameOf(s.field)) return false;
      if (!s.value || (proven(s) && letters(s.quote).includes(letters(s.value)))) return true;
      ask(
        of,
        `'${nameList(of)}' 뒤에 ${nameOf(s.field)}이(가) '${s.value}'이(가) 되나요? 원문에서 근거를 찾지 못했습니다.`
      );
      return false;
    });
    // 닫으면 온 화면으로 돌아가므로 갈 곳을 묻지 않는다.
    if (a.question && a.do !== '닫기') ask(of, a.question);
    return [{ ...a, items: of, to, sets }];
  });
  const kept = (before?.actions ?? []).flatMap((a) => {
    const of = a.items.filter((id) => known.has(id) && !decided.has(id));
    return of.length ? [{ ...a, items: of }] : [];
  });
  const patched = new Set(decided);
  kept.forEach((a) => a.items.forEach((id) => decided.add(id)));
  actions.push(...kept);
  const left = all.filter((x) => pressable(x) && !decided.has(x.id));
  for (const text of new Set(left.map((x) => x.text)))
    actions.push(
      undecided(
        left.filter((x) => x.text === text).map((x) => x.id),
        `'${text}'을(를) 누르면 무엇을 하나요?`
      )
    );
  const placed = answer.unique.map((u) => ({ ...u, view: viewNamed(items, u.view) || u.view }));
  const unique = placed.filter((u) => {
    const of = holds.forms.find((f) => f.view === u.view)?.of;
    if (!proven(u)) {
      ask([], `'${u.fields.join(', ')}'이(가) 겹치면 막나요? 원문에서 근거를 찾지 못했습니다.`);
      return false;
    }
    const fields = new Set(
      holds.forms
        .filter((f) => f.of === of)
        .flatMap((f) => items[f.view] ?? [])
        .filter((x) => x.kind === '입력칸' || x.kind === '선택상자')
        .flatMap((x) => Object.keys(alias({ [nameOf(x.text)]: '' })))
    );
    const none = u.fields.filter((name) => !fields.has(nameOf(name)));
    if (of && u.fields.length && !none.length) return true;
    ask(
      [],
      `'${u.fields.join(', ')}'이(가) 겹치면 막으려면 ${none.join(', ') || '그 항목'}을(를) 어느 칸에 적는지 알아야 합니다. 어느 칸인가요?`
    );
    return false;
  });
  for (const q of before?.questions ?? []) {
    const of = q.items.filter((id) => known.has(id) && !patched.has(id));
    if (of.length || !q.items.length) ask(of, q.question);
  }
  const conditions: Condition[] = [];
  for (const c of answer.conditions) {
    const mine = c.items.filter((id) => known.has(id));
    const view = viewNamed(items, c.view);
    if (!mine.length || !view) continue;
    // 날짜 기준과 기간 버튼을 따로 적어도 한 시안의 기간은 하나다.
    const same = conditions.find((x) => c.kind === '기간' && x.kind === c.kind && x.view === view);
    if (same) same.items = [...new Set([...same.items, ...mine])];
    else conditions.push({ ...c, view, items: mine });
  }
  return {
    actions,
    conditions,
    unique,
    waiting: answer.waiting.filter(proven),
    choices: answer.choices.flatMap((c) => {
      const said = letters(source[c.ref] ?? '');
      const values = c.values.filter((v) => letters(v) && said.includes(letters(v)));
      return known.has(c.item) && values.length ? [{ ...c, values }] : [];
    }),
    enter: answer.enter,
    questions,
  };
}

/** 있는 설계서에 바뀐 것을 더해 검사한다. */
export function changeSpec(
  edits: SpecEdits,
  before: ScreenSpec,
  ...[items, holds, views, source]: [
    Record<string, Item[]>,
    Holds,
    Set<string>,
    Record<string, string>,
  ]
): ScreenSpec {
  const next = soundSpec(edits, items, holds, views, source, before);
  const known = new Set(
    Object.values(items)
      .flat()
      .map((x) => x.id)
  );
  const again = (part: SpecEdits['redo'][number]) => edits.redo.includes(part);
  const more = <T>(part: SpecEdits['redo'][number], old: T[], now: T[]) =>
    again(part) ? now : [...old, ...now.filter((x) => !old.includes(x))];
  return {
    ...next,
    conditions: again('conditions')
      ? next.conditions
      : [
          ...before.conditions.filter((c) => c.items.every((id) => known.has(id))),
          // 이미 조건을 정한 시안은 전체를 다시 적었을 때만 바꾼다.
          ...next.conditions.filter((c) => !before.conditions.some((x) => x.view === c.view)),
        ],
    unique: more('unique', before.unique, next.unique),
    waiting: more('waiting', before.waiting, next.waiting),
    choices: more('choices', before.choices, next.choices),
    enter: again('enter') ? next.enter : before.enter,
  };
}
/**
 * 다음 회차 자료가 바꿀 수 있는 것만 남긴다. 글로 합의한 동작은 개발자가 고르기 전에는 바꾸지 않고,
 * 새 자료에 근거가 없거나 보류한 내용에서 나온 것도 쓰지 않는다. fresh는 새 자료의 쓸 수 있는 번호다.
 */
export function editsInRound(edits: SpecEdits, before: ScreenSpec, fresh: Set<string>) {
  const said: string[] = [];
  const from = (x: { ref: string }) => fresh.has(x.ref);
  const actions = edits.actions.flatMap((a) => {
    const items = a.items.filter((id) => {
      const old = before.actions.find((x) => x.items.includes(id));
      if (!old || old.do === '정해야 함') return true;
      if (old.basis === '글')
        said.push(`합의한 동작을 바꾸는 새 자료라 바꾸지 않았습니다: ${a.do}`);
      return old.basis !== '글' && a.basis === '글' && from(a);
    });
    const sets = a.sets.filter((s) => !s.value || from(s));
    return items.length && (a.basis !== '글' || from(a)) ? [{ ...a, items, sets }] : [];
  });
  return {
    said: [...new Set(said)],
    edits: {
      ...edits,
      actions,
      unique: edits.unique.filter(from),
      waiting: edits.waiting.filter(from),
      choices: edits.choices.filter(from),
      redo: [],
      texts: [],
    } satisfies SpecEdits,
  };
}
/** 시안에서 읽은 글자와 자리를 고친다. 바꾼 글자는 요청이나 자료에 있어야 한다. */
export function editDrawn(
  drawn: { items: Record<string, Item[]>; layout: Record<string, ViewLayout> },
  { texts, places }: Pick<SpecEdits, 'texts' | 'places'>,
  source: string,
  /** 글이 더한 항목. 시안에는 없다. */
  added: Item[] = []
) {
  const said = letters(source);
  const change = (x: Item) => {
    const mine = texts.filter(
      (t) => t.item === x.id && t.from && (!letters(t.to) || said.includes(letters(t.to)))
    );
    const edit = (text: string) => mine.reduce((all, t) => all.replaceAll(t.from, t.to), text);
    return mine.length
      ? { ...x, text: edit(x.text), value: edit(x.value), rows: x.rows?.map(edit) }
      : x;
  };
  const items = Object.fromEntries(
    Object.entries(drawn.items).map(([v, list]) => [v, list.map(change)])
  );
  const every = Object.values(drawn.items).flat();
  const edited = Object.values(items)
    .flat()
    .flatMap((x, i) => (x === every[i] ? [] : [x.id]));
  const revalued = Object.values(items)
    .flat()
    .flatMap((x, i) => (x.value === every[i]!.value ? [] : [x.id]));
  const columns = new Set(
    [...every, ...added].flatMap((x) => (x.kind === '표의 열' ? [x.id] : []))
  );
  const move = (layout: ViewLayout): ViewLayout => {
    let lines = layout.lines;
    for (const { item, after, look } of places) {
      const now = lines.flatMap((l) => l.cells).find((c) => c.item === item);
      const next = lines.flatMap((l) => l.cells).find((c) => c.item === after);
      if (now)
        lines = lines.map((l) => ({
          ...l,
          cells: l.cells.map((c) => (c === now ? { ...c, look } : c)),
        }));
      if (!next || item === after) continue;
      const cell = {
        ...(now ?? { item, w: 10, hint: false, tall: false }),
        look,
        x: next.x + next.w,
      };
      lines = lines
        .map((l) => ({
          ...l,
          cells: l.cells
            .filter((c) => c.item !== item)
            .flatMap((c) => (c.item === after ? [c, cell] : [c])),
        }))
        .filter((l) => l.cells.length);
    }
    const { picture, ...rest } = layout;
    const here = new Set(layout.lines.flatMap((l) => l.cells.map((c) => c.item)));
    const now =
      picture &&
      editPicture(
        picture,
        edited,
        places.filter((p) => here.has(p.item) || here.has(p.after)),
        (id) => columns.has(id),
        revalued
      );
    return { ...rest, lines, ...(now && { picture: now }) };
  };
  return {
    items,
    layout: Object.fromEntries(Object.entries(drawn.layout).map(([v, l]) => [v, move(l)])),
  };
}

/** 시안에서 읽은 값을 글자 그대로 자료로 옮긴다. at은 그 행이 그려진 시안이고, 상세 시안의 행에는 '상세'가 붙는다. */
export function drawnRows(
  items: Record<string, Item[]>,
  layout: Record<string, ViewLayout>,
  holds: Holds
): Record<string, Row[]> {
  const rows: Record<string, Row[]> = {};
  const hints = new Set(
    Object.values(layout).flatMap((l) =>
      l.lines.flatMap((x) => x.cells.flatMap((c) => (c.hint ? [c.item] : [])))
    )
  );
  const listed = new Set(holds.lists.flatMap((l) => l.items));
  for (const { view, of, items: columns } of holds.lists) {
    const list = (rows[of] ??= []);
    const mine = (items[view] ?? []).filter((x) => x.kind === '표의 열' && columns.includes(x.id));
    const most = Math.max(0, ...mine.map((x) => x.rows?.length ?? 0));
    for (let i = 0; i < most; i++) {
      const row: Row = {};
      for (const x of mine) {
        const text = x.rows?.[i] ?? '';
        const name = nameOf(x.text);
        // 이름이 없거나 앞 열과 겹치면 열의 번호로 둔다. 버리면 시안에 있던 값이 사라진다.
        if (!name || name in row) row[x.id] = text;
        else Object.assign(row, { [name]: text }, split(x.text, text));
      }
      if (Object.values(row).some(Boolean))
        list.push({ ...row, id: `${view}-${list.length + 1}`, at: view });
    }
  }
  for (const { view, of, mode } of holds.forms) {
    const list = (rows[of] ??= []);
    const row: Row = {};
    for (const x of items[view] ?? [])
      if (
        ['글', '입력칸', '선택상자'].includes(x.kind) &&
        x.value &&
        nameOf(x.text) &&
        !hints.has(x.id) &&
        !listed.has(x.id)
      )
        row[nameOf(x.text)] ??= x.value;
    if (!Object.keys(row).length) continue;
    // 조회·수정 시안의 값이 목록의 한 행과 모두 같으면 같은 것이다. 겹치는 이름이 하나뿐이면 정하지 않는다.
    const same = list.filter((r) => {
      const both = Object.keys(row).filter((name) => name in r);
      return (
        both.length > 1 && !r.at!.endsWith('상세') && both.every((name) => r[name] === row[name])
      );
    });
    const twin = same.filter((r) => r.at === same[0]!.at).length === 1 ? same[0] : undefined;
    if (mode !== '등록' && twin)
      Object.assign(twin, { ...row, ...twin, drawn: `${twin.drawn ?? ''} ${view}`.trim() });
    else list.push({ ...row, id: view + '-0', at: view + ' 상세', drawn: view });
  }
  return rows;
}
