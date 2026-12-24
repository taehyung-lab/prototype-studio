import { z } from 'zod';
import type { DemoMaterial, Unit } from './materials';
import { addition, quoted, type Item } from './source';

/**
 * 시연 한 버전. AI가 정하는 것과 앱이 맡는 것을 나눈다.
 * AI: 시안의 항목 읽기(items), 화면(screens), 함께 쓰는 자료(tables)와 규칙(rules), 모양(css), 정리글(notes), 화면 코드(script).
 * 앱: 왼쪽 메뉴와 정리본, 격리, 자료 보관, 번호 대조, 화면과 시안의 대조, 버튼 검사, 버전.
 */
const id = z.string().regex(/^[A-Za-z][A-Za-z0-9_]*$/);
export const screen = z.object({
  id,
  unit: z.string(),
  menu: z.string(),
  title: z.string(),
  /** 이 화면으로 묶은 시안 번호. */
  from: z.array(z.string()),
});
export const table = z.object({
  name: id,
  note: z.string(),
  columns: z.array(z.object({ name: id, values: z.string() })).min(1),
  rows: z.array(z.array(z.string())),
});
export const rule = z.object({
  name: id,
  meaning: z.string(),
  refs: z.array(z.string()),
  /** 이 규칙을 말한 자료의 글을 그대로 옮긴 것. */
  quote: z.string(),
  code: z.string(),
  examples: z.array(z.object({ args: z.string(), expected: z.string() })),
});
export const noteStatuses = ['합의', '방향만 합의', '미확정', '요청', '설명'] as const;
/** 자료에서 정한 내용 하나. screens는 이 내용이 적용되는 모든 화면이고, 다른 묶음의 화면일 수 있다. */
export const decision = z.object({
  refs: z.array(z.string()),
  screens: z.array(z.string()),
  status: z.enum(noteStatuses),
  text: z.string(),
  /** 회의자료처럼 보이는 정리본에 쓴다. topic은 안건, teams는 자료에 적힌 팀, talk는 결론까지 오간 이야기다. */
  topic: z.string(),
  teams: z.array(z.string()),
  talk: z.string(),
  /** 글이 화면에 두라고 직접 말한 항목. */
  adds: z.array(addition),
});
export const note = decision.extend({
  shown: z.enum(['시연에 있음', '일부만', '없음']),
  reason: z.string(),
});
/** 화면을 만든 AI가 정리글마다 실제로 넣은 화면을 답한다. reason은 다 보여 주지 못한 까닭이다. */
export const report = z.object({
  note: z.string(),
  screens: z.array(z.string()),
  reason: z.string(),
});
/** 화면을 말하지 않은 자료는 비어 있고, 정리본만 만든다. */
export const menuAnswer = z.object({ screens: z.array(screen) });
/** 공통 자료의 뼈대. 행은 번호와 그 값이 보이는 시안만 정하고, 값은 여러 묶음이 나눠 채운다. */
export const outlineAnswer = z.object({
  tables: z.array(
    table.extend({ rows: z.array(z.object({ id: z.string(), from: z.array(z.string()) })) })
  ),
});
export const rowsAnswer = z.object({
  tables: z.array(z.object({ name: z.string(), rows: z.array(z.array(z.string())) })),
});
export const cssAnswer = z.object({ css: z.string() });
export const partAnswer = z.object({ script: z.string(), shown: z.array(report) });
export const rulesAnswer = z.object({ rules: z.array(rule) });
export const notesAnswer = z.object({ notes: z.array(decision) });
/** old는 코드에 정확히 한 번 나오는 원문 조각이다. */
export const editsAnswer = z.object({
  edits: z.array(z.object({ old: z.string(), new: z.string() })),
});
/** 새 내용과 기존 정리글의 사이. replaces는 그 정리글의 id다. */
const relation = {
  replaces: z.string(),
  relation: z.enum(['새 내용', '보완', '바꿈']),
};
/** 다음 회차 자료의 정리글. */
export const roundNotesAnswer = z.object({ notes: z.array(decision.extend(relation)) });
export const planAnswer = z.object({
  summary: z.string(),
  /** 답할 수 없을 만큼 요청이 모호하면 물어볼 말. 없으면 빈 글자. */
  question: z.string(),
  rules: z.array(rule),
  columns: z.array(z.object({ table: z.string(), name: id, values: z.string(), fill: z.string() })),
  /** 새 시안에 보이는 행. 지금 있는 표에 더한다. */
  rows: z.array(
    z.object({
      table: z.string(),
      cells: z.array(z.object({ column: z.string(), value: z.string() })),
    })
  ),
  notes: z.array(note.extend(relation)),
  screens: z.array(screen),
  /** notes는 이 일의 근거가 되는 기존 정리글, refs는 새 자료의 번호다. */
  tasks: z.array(
    z.object({
      unit: z.string(),
      what: z.string(),
      notes: z.array(z.string()),
      refs: z.array(z.string()),
    })
  ),
});

export type Screen = z.infer<typeof screen>;
export type Table = z.infer<typeof table>;
export type Rule = z.infer<typeof rule>;
export type Decision = z.infer<typeof decision>;
/** lost는 화면에 두려 했지만 자료에서 그 말을 찾지 못해 뺀 항목이다. */
export type NoteText = z.infer<typeof note> & { lost?: string[] };
/** proposals는 새 자료가 이미 합의한 내용과 다를 때의 새 내용이다. 개발자가 고르기 전에는 기존 합의를 유지한다. */
export type Proposal = NoteText & { id: string; round: number };
export type Note = NoteText & { id: string; proposals?: Proposal[] };
export type Demo = {
  screens: Screen[];
  /** 화면들이 함께 쓰는 자료, 규칙, 모양. */
  base: { tables: Table[]; rules: Rule[]; css: string };
  notes: Note[];
  /** 시안 번호 → 시안에서 읽은 항목. */
  items: Record<string, Item[]>;
  /** 묶음마다의 화면 코드. 키는 묶음 번호다. */
  scripts: Record<string, string>;
  /** 자동으로 고친 뒤에도 남은 문제. */
  problems: string[];
  /** 새 자료를 기존 합의와 이으며 앱이 정한 것. 사람이 볼 수 있게 다음 버전에도 남긴다. */
  said?: string[];
  /** 앱이 맞는지 틀린지 가리지 못한 것. 고치지 않고 사람에게 보인다. */
  unsure: string[];
};
export type DemoVersion = {
  number: number;
  /** 몇 차 시연인지. 같은 회차에서 고치면 회차는 그대로다. */
  round: number;
  createdAt: string;
  request: string;
  summary: string;
  /** 바뀐 곳. 첫 버전은 비어 있다. */
  changed: string[];
  /** unsure가 없으면 시안과 맞춰 보기 전에 만든 버전이다. */
  counts: {
    refs: number;
    linked: number;
    screens: number;
    placed: number;
    problems: number;
    unsure?: number;
  };
};
export type DemoWork = {
  /** 보관한 답을 나눠 쓰는 범위. 답을 쓸 수 없어 멈췄으면 바꿔서, 이어 할 때 새로 묻게 한다. */
  run: string;
  state: 'running' | 'stopped' | 'done';
  kind: 'make' | 'change';
  step: string;
  done: number;
  total: number;
  startedAt: string;
  /** 만드는 중에 볼 수 있게 된 횟수. 처음은 정리본만, 다음부터는 만든 화면까지 있다. */
  ready?: number;
  /** 끝난 작업에 걸린 시간. */
  ms?: number;
  problem?: string;
  /** 답을 받아야 이어 할 수 있는 물음. */
  question?: string;
  change?: ChangeRequest;
};
export type ChangeRequest = {
  text: string;
  /** 고칠 기준 버전. 그사이 새 버전이 생겼으면 받지 않는다. */
  base: number;
  screen?: string;
  /** 받아들일 제안의 번호. */
  adopt?: string;
  /** 다음 회차 자료. 있으면 새 회차가 된다. */
  materials?: DemoMaterial[];
};
/** 저장하는 시연 하나. 버전의 내용(Demo)은 버전마다 따로 저장한다. */
export type DemoRecord = {
  id: string;
  title: string;
  createdAt: string;
  materials: DemoMaterial[];
  /** 회차마다 넣은 자료 수. 자료 번호는 회차가 늘어도 바뀌지 않는다. */
  rounds: number[];
  versions: DemoVersion[];
  work?: DemoWork;
};
export type DemoSummary = Pick<DemoRecord, 'id' | 'title' | 'createdAt' | 'versions' | 'work'>;
/** 시연 화면이 보이는 내용. 확인할 것은 최신 버전의 것이다. */
export type DemoView = DemoSummary & {
  materials: { name: string; type: DemoMaterial['type']; gaps: string[] }[];
  /** id는 제안의 번호, note는 기존 정리글의 번호다. */
  proposals: { id: string; note: string; text: string; proposal: string; round: number }[];
  problems: string[];
  unsure: string[];
  /** 자료에 동작이 없어 누르면 그렇게 알리는 것. */
  unknown: string[];
};

/** 원본의 모든 시안이 정확히 한 화면에 있고, 화면 이름이 겹치지 않는지 본다. 빠진 시안은 '참고' 화면에 모아 둔다. 시안도 화면을 말하는 글도 없는 묶음은 화면 없이 정리본에만 둔다. */
export function placeScreens(answered: Screen[], units: Unit[]) {
  const taken = new Set<string>();
  const ids = new Set<string>();
  const screens: Screen[] = [];
  for (const s of answered) {
    const unit = units.find((u) => u.id === s.unit);
    if (!unit || ids.has(s.id)) continue;
    const from = s.from.filter((x) => unit.screens.some((o) => o.id === x) && !taken.has(x));
    if (!from.length && unit.screens.length) continue;
    from.forEach((x) => taken.add(x));
    ids.add(s.id);
    screens.push({ ...s, from });
  }
  for (const u of units) {
    const lost = u.screens.map((s) => s.id).filter((x) => !taken.has(x));
    if (lost.length)
      screens.push({
        id: 'rest_' + u.id,
        unit: u.id,
        menu: '참고',
        title: '그 밖의 내용',
        from: lost,
      });
  }
  return screens;
}
/** 기존 합의와 달라 제안으로 남긴 번호도 다룬 것이다. */
export const missingRefs = (
  refs: string[],
  notes: (Pick<Note, 'refs'> & Pick<Partial<Note>, 'proposals'>)[]
) => {
  const got = new Set(
    notes.flatMap((n) => [...n.refs, ...(n.proposals ?? []).flatMap((p) => p.refs)])
  );
  return refs.filter((r) => !got.has(r));
};
/** 자료의 글을 그대로 옮겨 근거로 댄 규칙만 쓴다. */
export const soundRules = (rules: Rule[], source: string) =>
  rules.filter((r) => quoted(r.quote, source));
/** 자료에 동작이 없다고 표시한 것. */
export const unknownActions = (scripts: Demo['scripts']) => [
  ...new Set(
    Object.values(scripts).flatMap((s) =>
      [...s.matchAll(/\.unknown\(\s*(['"`])([^'"`$]+)\1/g)].map((m) => m[2]!)
    )
  ),
];
/** 원본에 없는 번호와 화면을 지운다. 근거가 하나도 남지 않으면 근거 없는 문장이므로 뺀다. */
export function soundNotes<T extends Decision>(notes: T[], refs: Set<string>, screens: Screen[]) {
  const known = new Set(screens.map((s) => s.id));
  return notes.flatMap((n) => {
    const kept = [...new Set(n.refs)].filter((r) => refs.has(r));
    return kept.length
      ? [{ ...n, refs: kept, screens: [...new Set(n.screens)].filter((s) => known.has(s)) }]
      : [];
  });
}
const letters = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, '');
/** 자료의 글을 길게 그대로 옮긴 문장을 뺀다. 원문은 앱에서만 보이고 내려받는 파일에는 없어야 한다. */
function ownWords(talk: string, said: string) {
  const source = letters(said);
  const copied = (sentence: string) => {
    const s = letters(sentence);
    const long = Math.min(20, s.length);
    if (long < 12) return false;
    for (let i = 0; i + long <= s.length; i++)
      if (source.includes(s.slice(i, i + long))) return true;
    return false;
  };
  return talk
    .split(/(?<=[.!?])\s+|\n+/)
    .filter((x) => !copied(x))
    .join(' ');
}
/** 팀은 질문에 적힌 역할과 자료에 있는 이름만, 오간 이야기는 원문을 옮기지 않은 문장만 남긴다. */
export const soundTalk = <T extends Decision>(note: T, originals: Unit['originals']): T => {
  const from = note.refs.flatMap((r) => originals[r] ?? []);
  const said = from.map((o) => o.text).join('\n');
  const teams = [
    ...from.flatMap((o) => o.role ?? []),
    ...note.teams.filter((name) => quoted(name, said)),
  ];
  // 근거로 대지 않은 번호의 글을 옮겼을 수도 있어 전체와 비교한다.
  const all = Object.values(originals).map((o) => o.text);
  return { ...note, teams: [...new Set(teams)], talk: ownWords(note.talk, all.join('\n')) };
};
/**
 * 정리글이 적용될 화면과 실제로 들어간 화면을 대조한다. reports는 화면을 새로 만든 묶음의 답이다.
 * 답에 없는 화면은 들어가지 않은 것으로 보고 이름을 드러낸다.
 */
export function settleShown<T extends NoteText & { id: string }>(
  notes: T[],
  screens: Screen[],
  reports: Record<string, z.infer<typeof report>[]>
): T[] {
  return notes.map((n) => {
    const due = screens.filter((s) => reports[s.unit] && n.screens.includes(s.id));
    if (!due.length) return n;
    // 정해지지 않은 내용은 시연에 넣지 않는 것이 맞다. 빠졌다고 알리지 않는다.
    const undecided = n.status === '미확정' || n.status === '요청';
    const mine = [...new Set(due.map((s) => s.unit))].flatMap((u) =>
      reports[u]!.filter((r) => r.note === n.id)
    );
    const lost = due.filter((s) => !mine.some((r) => r.screens.includes(s.id)));
    const reasons = [
      ...new Set(mine.map((r) => r.reason.trim()).filter(Boolean)),
      ...(lost.length && !undecided
        ? ['들어가지 않은 화면: ' + lost.map((s) => s.title).join(', ')]
        : []),
    ];
    return {
      ...n,
      shown:
        lost.length === due.length
          ? '없음'
          : lost.length || reasons.length
            ? '일부만'
            : '시연에 있음',
      reason: reasons.join(' '),
    };
  });
}
export function countLinks(demo: Demo, units: Unit[]): DemoVersion['counts'] {
  const refs = units.flatMap((u) => u.refs);
  const originals = units.flatMap((u) => u.screens.map((s) => s.id));
  const placed = new Set(demo.screens.flatMap((s) => s.from));
  return {
    refs: refs.length,
    linked: refs.length - missingRefs(refs, demo.notes).length,
    screens: originals.length,
    placed: originals.filter((x) => placed.has(x)).length,
    problems: demo.problems.length,
    unsure: demo.unsure.length,
  };
}

/**
 * 실행해야만 드러나는 이름 오류를 코드에서 미리 찾는다. 입력한 뒤에만 부르는 규칙이나 이동은
 * 버튼을 눌러 보는 검사가 지나칠 수 있다.
 */
export function unknownNames(script: string, demo: Pick<Demo, 'screens' | 'base'>) {
  const found = new Set<string>();
  const names = (pattern: RegExp) => [...script.matchAll(pattern)].map((m) => m[1]!);
  const escape = (list: string[]) => [...new Set(list)].join('|');
  const demoNames = escape([
    'Demo',
    ...names(/\b([A-Za-z_$][\w$]*)\s*=\s*(?:window\.)?Demo\s*[,;\n]/g),
  ]).replaceAll('$', '\\$');
  const alias = (key: string) =>
    escape([
      `(?:${demoNames})\\.${key}`,
      ...names(
        new RegExp(`([A-Za-z_$][\\w$]*)\\s*=\\s*(?:${demoNames})\\.${key}\\s*[,;\\n]`, 'g')
      ).map((x) => '\\b' + x.replaceAll('$', '\\$')),
    ]);
  const known = {
    rules: demo.base.rules.map((r) => r.name),
    db: demo.base.tables.map((t) => t.name),
  };
  for (const [key, list] of Object.entries(known))
    for (const name of names(new RegExp(`(?<![\\w$.])(?:${alias(key)})\\.([A-Za-z_]\\w*)`, 'g')))
      if (!list.includes(name))
        found.add((key === 'rules' ? '공통 규칙에 없는 이름 ' : '공통 자료에 없는 표 ') + name);
  for (const name of names(new RegExp(`(?:${demoNames})\\.go\\(\\s*['"]([^'"]+)['"]`, 'g')))
    if (!demo.screens.some((s) => s.id === name)) found.add('없는 화면으로 이동 ' + name);
  return [...found];
}
/**
 * 코드가 바뀐 화면. 한 묶음의 코드에는 여러 화면이 있어 화면을 시작하는 자리로 나눠 비교한다.
 * 첫 화면보다 앞은 여러 화면이 함께 쓰는 코드(shared)다.
 */
export function changedScreens(before: string | undefined, after: string, screens: Screen[]) {
  const parts = (code: string) => {
    const starts = screens
      .map((s) => ({
        id: s.id,
        at: code.search(new RegExp(`\\.screen\\(\\s*['"\`]${s.id}['"\`]`)),
      }))
      .filter((x) => x.at >= 0)
      .sort((a, b) => a.at - b.at);
    return new Map([
      ['', code.slice(0, starts[0]?.at)],
      ...starts.map(({ id, at }, i) => [id, code.slice(at, starts[i + 1]?.at)] as const),
    ]);
  };
  if (before === undefined) return { shared: false, screens };
  const [old, now] = [parts(before), parts(after)];
  return {
    shared: old.get('') !== now.get(''),
    screens: screens.filter((s) => old.get(s.id) !== now.get(s.id)),
  };
}
/** AI가 준 고칠 곳을 적용한다. 정확히 한 번 나오는 조각만 바꾸고, 못 바꾼 수를 돌려준다. */
export function applyEdits(code: string, edits: z.infer<typeof editsAnswer>['edits']) {
  let missed = 0;
  for (const e of edits) {
    if (e.old && code.split(e.old).length === 2) code = code.replace(e.old, () => e.new);
    else missed++;
  }
  return { code, missed };
}

type Changed = z.infer<typeof planAnswer>;
/** 글, 상태, 화면에 둘 항목이 모두 같은지. 새 자료가 항목을 되풀이해 적지 않은 것은 다른 것이 아니다. */
const sameDecision = (old: NoteText, text: NoteText) => {
  const adds = (n: NoteText) => n.adds.map((a) => [a.kind, a.text, a.replaces].join('|')).sort();
  return (
    old.text === text.text &&
    old.status === text.status &&
    (!text.adds.length || adds(old).join() === adds(text).join())
  );
};
/**
 * 정리글을 고친다. 개발자가 요청한 것이면 바꾸고, 새 자료에서 나온 것이면 이미 합의한 글은
 * 그대로 두고 새 내용을 proposals에 더한다. 어느 쪽이든 이전 근거 번호는 잃지 않는다.
 */
export function mergeNotes(
  before: Note[],
  changed: (NoteText & { replaces: string })[],
  round: number,
  asked: boolean
) {
  const notes = before.map((n) => ({ ...n }));
  let next = Math.max(0, ...notes.map((n) => +n.id.slice(1))) + 1;
  for (const { replaces, ...text } of changed) {
    const old = notes.find((n) => n.id === replaces);
    if (!old) notes.push({ ...text, id: 'n' + next++ });
    else {
      const all = {
        refs: [...new Set([...old.refs, ...text.refs])],
        screens: [...new Set([...old.screens, ...text.screens])],
        teams: [...new Set([...old.teams, ...text.teams])],
      };
      if (asked || old.status !== '합의') Object.assign(old, text, all);
      else if (sameDecision(old, text)) Object.assign(old, all);
      else {
        const waiting = old.proposals ?? [];
        const id = `${old.id}-${round}-${waiting.length + 1}`;
        old.proposals = [...waiting, { ...text, round, id }];
      }
    }
  }
  return notes;
}
/** 새 자료의 규칙이 이미 합의한 계산을 바꾸려는 것. note는 그 계산을 정한 정리글이고, 찾지 못하면 비어 있다. */
export function contested(before: Rule[], changed: Rule[], notes: Note[]) {
  return changed.flatMap((rule) => {
    const old = before.find((x) => x.name === rule.name);
    if (!old || old.code === rule.code) return [];
    const from = notes.filter((n) => n.refs.some((r) => old.refs.includes(r)));
    const note = from.find((n) => n.status === '합의')?.id ?? '';
    // 아직 정하지 않은 글에서만 나온 계산은 새 자료로 정할 수 있다.
    return from.length && !note ? [] : [{ rule, note }];
  });
}
/**
 * 새 자료의 내용을 어디에 둘지 정한다. AI가 답한 관계보다 앱이 비교한 것이 먼저다. 합의한 계산을 바꾸는
 * 규칙과 같은 번호에서 나온 글은 그 합의의 제안이 된다. 바꾼다는데 어느 합의인지 하나로 정할 수 없는
 * 내용은 미확정으로 두고 그 번호를 open으로 돌려준다. 앱이 정한 것은 said로 알린다.
 */
export function relateNotes(
  changed: Related[],
  before: Note[],
  against: { rule: Rule; note: string }[] = []
) {
  const said: string[] = [];
  const open = new Set(against.flatMap((x) => (x.note ? [] : x.rule.refs)));
  const notes = changed.map(({ relation, ...n }) => {
    const claim = against.find((x) => x.note && x.rule.refs.some((r) => n.refs.includes(r)));
    if (claim) return { ...n, replaces: claim.note };
    const old = before.find((x) => x.id === n.replaces);
    if (relation === '보완' && (old?.status === '합의' || old?.status === '방향만 합의')) {
      said.push(
        `새 자료를 기존 합의의 보완으로 보고 함께 두었습니다. 기존: ${old.text} 새 자료: ${n.text}`
      );
      return { ...n, replaces: '' };
    }
    const unclear = n.refs.some((r) => open.has(r));
    if (!unclear && (relation !== '바꿈' || old)) return n;
    const near = before.filter(
      (x) => x.status === '합의' && x.screens.some((s) => n.screens.includes(s))
    );
    if (!unclear && near.length === 1) return { ...n, replaces: near[0]!.id };
    said.push(`기존 합의를 바꾼다는 새 자료인데 어느 합의인지 찾지 못했습니다: ${n.text}`);
    n.refs.forEach((r) => open.add(r));
    // 정해지지 않은 내용이라 화면에 둘 항목도 없다.
    return { ...n, replaces: '', status: '미확정' as const, adds: [] };
  });
  return { notes, said, open };
}
type Related = NoteText & { replaces: string; relation: Changed['notes'][number]['relation'] };
const proposalRefs = (notes: Note[]) =>
  new Set(notes.flatMap((n) => (n.proposals ?? []).flatMap((p) => p.refs)));
/**
 * 고르기 전이라 화면에 넣으면 안 되는 할 일인지. 근거로 적은 새 자료의 번호로 가린다.
 * 새 자료의 번호를 적지 않았으면 무엇에서 나온 일인지 알 수 없어, 보류한 내용이 하나라도 있으면 하지 않는다.
 */
export function isHeld(task: Changed['tasks'][number], notes: Note[], open: Set<string>) {
  const waiting = notes.filter((n) => n.proposals?.length);
  const refs = proposalRefs(notes);
  if (!task.refs.length) return waiting.length + open.size > 0;
  return (
    task.refs.some((r) => refs.has(r) || open.has(r)) ||
    waiting.some((n) => task.notes.includes(n.id))
  );
}
/** 새 자료의 다른 내용을 받아들인다. 남은 제안은 그대로 두어 따로 고르게 한다. */
export const adoptProposal = (notes: Note[], id: string): Note[] =>
  notes.map((n) => {
    const chosen = n.proposals?.find((p) => p.id === id);
    if (!chosen) return n;
    const { id: _, round: __, ...text } = chosen;
    return {
      ...n,
      ...text,
      refs: [...new Set([...n.refs, ...text.refs])],
      screens: [...new Set([...n.screens, ...text.screens])],
      teams: [...new Set([...n.teams, ...text.teams])],
      proposals: n.proposals!.filter((p) => p !== chosen),
    };
  });
/** 새 자료의 다른 내용을 받아들이지 않는다. 무엇을 채택하지 않았는지는 근거와 함께 남긴다. */
export const keepAgreed = (notes: Note[], id: string): Note[] =>
  notes.map((n) => {
    const turned = n.proposals?.find((p) => p.id === id);
    return turned
      ? {
          ...n,
          proposals: n.proposals!.filter((p) => p !== turned),
          refs: [...new Set([...n.refs, ...turned.refs])],
          reason: [n.reason, `${turned.round}차 자료의 다른 내용은 채택하지 않음: ${turned.text}`]
            .filter(Boolean)
            .join(' '),
        }
      : n;
  });
/** 규칙을 더하거나 바꾼다. held는 고르기 전이라 쓰면 안 되는 규칙이다. */
export function mergeRules(before: Rule[], changed: Rule[], held: (rule: Rule) => boolean) {
  const rules = [...before];
  for (const r of changed) {
    if (held(r)) continue;
    const at = rules.findIndex((x) => x.name === r.name);
    if (at < 0) rules.push(r);
    else rules[at] = r;
  }
  return rules;
}
/** 보류한 내용이나 아직 정해지지 않은 내용에서 나왔는지. */
export const isWaiting = (refs: string[], notes: Note[], open: Set<string>) => {
  const waiting = proposalRefs(notes);
  return refs.some((r) => waiting.has(r) || open.has(r));
};
export const versionName = (v: Pick<DemoVersion, 'round' | 'number'>) =>
  v.round + '차 시연 v' + v.number;
