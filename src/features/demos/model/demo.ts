import { z } from 'zod';
import type { OpenQuestion } from './plan';
import type { DemoMaterial, Unit } from './materials';
import type { agreedAnswer, Holds, ScreenSpec, ViewLayout } from './screen-spec';
import { addition, quoted, viewItems, viewsOf, type Item } from './source';

/**
 * 시연 한 버전. AI가 정하는 것과 앱이 맡는 것을 나눈다.
 * AI: 시안의 항목과 배치 읽기(items, layout), 화면(screens), 정리글(notes), 항목마다 하는 일(specs, holds).
 * 앱: 설계서대로 화면 그리기(scripts), 근거와 번호 대조, 정리본, 격리, 자료 보관, 시안과의 대조, 버튼 검사, 버전.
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
/** 화면을 말하지 않은 자료는 비어 있고, 정리본만 만든다. */
export const menuAnswer = z.object({ screens: z.array(screen) });
export const notesAnswer = z.object({ notes: z.array(decision) });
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
  notes: z.array(decision.extend(relation)),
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
  /** 묶음마다의 화면 코드. 키는 묶음 번호다. 설계서가 있으면 앱이 설계서에서 만든다. */
  scripts: Record<string, string>;
  /** 시안마다의 배치, 시안이 다루는 대상, 묶음마다의 설계서. 설계서로 만들기 전의 버전에는 없다. */
  layout?: Record<string, ViewLayout>;
  holds?: Holds;
  specs?: Record<string, ScreenSpec>;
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
  /** 자료로 알 수 없어 정해야 하는 것. */
  unknown: string[];
  /** 정해야 하는 것을 항목의 이름으로 모은 것. 설계서로 만들기 전의 버전이면 비어 있다. */
  questions: OpenQuestion[];
  /** 자료가 정했지만 시연에서 아직 움직이지 않는 규칙. */
  still: string[];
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
/** 자료로 알 수 없어 정해야 하는 것. 여러 묶음이 같은 것을 물으면 한 번만 보인다. */
export const unknownActions = ({ specs, scripts }: Pick<Demo, 'specs' | 'scripts'>) =>
  specs
    ? [...new Set(Object.values(specs).flatMap((s) => s.questions.map((q) => q.question)))]
    : codeUnknown(scripts);
/** 자료가 정했지만 시연에서 아직 움직이지 않는 규칙. */
export const stillRules = ({ specs }: Pick<Demo, 'specs'>) => [
  ...new Set(Object.values(specs ?? {}).flatMap((s) => s.waiting.map((w) => w.rule))),
];
/** 설계서로 만들기 전의 버전은 코드에 표시했다. */
const codeUnknown = (scripts: Demo['scripts']) => [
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
/** 정리글마다 어느 항목에서 이루어지는지 묶음이 답한 것. */
export type Report = z.infer<typeof agreedAnswer>['notes'][number];
/**
 * 정리글이 시연에 들어갔는지 정한다. reports는 이번에 설계한 묶음의 답이고 open은 할 일이 정해지지 않은 항목이다.
 * AI가 들어갔다고 해도 그 항목의 일이 정해지지 않았으면 일부만이고, 답에 없는 화면은 들어가지 않은 것이다.
 */
export function settleNotes(
  notes: Note[],
  screens: Screen[],
  reports: Record<string, Report[]>,
  open: Set<string>
): Note[] {
  return notes.map((n) => {
    const mine = screens.filter((s) => n.screens.includes(s.id));
    const due = [...new Set(mine.map((s) => s.unit))].filter((u) => reports[u]);
    if (!due.length) return n;
    if (n.status === '미확정' || n.status === '요청') return { ...n, shown: '없음', reason: '' };
    const said = due.map((unit) => ({ unit, at: reports[unit]!.find((r) => r.note === n.id) }));
    const here = said.filter((x) => x.at?.state !== '다른 화면의 일');
    const inside = here.filter((x) => x.at?.items.length && x.at.state !== '정해야 함');
    const full = inside.filter(
      (x) => x.at!.state === '설계서에 있음' && !x.at!.items.some((id) => open.has(id))
    );
    const lost = mine.filter((s) => here.some((x) => !x.at && x.unit === s.unit));
    // 이번에 설계하지 않은 화면에도 걸친 글은 그 화면의 상태까지 본다.
    const rest = mine.some((s) => !due.includes(s.unit)) ? [n.shown] : [];
    const done = here.length ? full.length === here.length : false;
    const shown =
      done && rest.every((x) => x === '시연에 있음')
        ? '시연에 있음'
        : inside.length || rest.some((x) => x !== '없음')
          ? '일부만'
          : '없음';
    const reasons = [
      ...here.map((x) => x.at?.question.trim() ?? ''),
      lost.length ? '들어가지 않은 화면: ' + lost.map((s) => s.title).join(', ') : '',
    ].filter(Boolean);
    return {
      ...n,
      shown,
      reason:
        shown === '시연에 있음'
          ? ''
          : [...new Set(reasons)].join(' ') ||
            (here.length ? '이 내용이 이루어질 항목의 일이 아직 정해지지 않음' : ''),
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

/** 앞 버전과 달라진 화면. 그리는 데 쓰는 것이 모두 같으면 화면도 같다. */
export function changedScreens(before: Demo, after: Demo) {
  const drawnFrom = (demo: Demo, s: Screen) => {
    const views = viewsOf(s);
    const items = views.map((v) => viewItems(demo, v));
    const mine = new Set(items.flat().map((x) => x.id));
    const spec = demo.specs?.[s.unit];
    return JSON.stringify([
      items,
      views.map((v) => demo.layout?.[v]),
      spec?.actions
        .flatMap(({ items, do: doing, to, sets }) =>
          items.filter((id) => mine.has(id)).map((id) => [id, doing, to, sets])
        )
        .sort(([a], [b]) => String(a).localeCompare(String(b))),
      spec?.conditions.filter((c) => views.includes(c.view)),
      spec?.unique.filter((u) => views.includes(u.view)),
      spec?.choices.filter((c) => mine.has(c.item)),
      spec?.enter,
    ]);
  };
  return after.screens.filter((s) => {
    const old = before.screens.find((x) => x.id === s.id);
    return !old || drawnFrom(before, old) !== drawnFrom(after, s);
  });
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
 * 바뀐 글의 항목을 앞의 항목과 합친다. 없애거나 바꾼다고 적지 않은 항목은 남긴다.
 * 항목의 번호는 글 안의 차례라서, 바뀐 항목은 제자리에 두고 새 항목은 뒤에 붙인다.
 */
function mergeAdds(old: NoteText['adds'], now: NoteText['adds']): NoteText['adds'] {
  const left = [...now];
  const named = (name: string, a: NoteText['adds'][number]) =>
    !!letters(a.text) && letters(name) === letters(a.text);
  const kept = old.map((a) => {
    // 이름이 같은 칸과 열이 함께 있으면 종류까지 같은 것이 그 항목이다.
    const next =
      left.find((b) => b.kind === a.kind && (named(b.replaces, a) || named(b.text, a))) ??
      left.find(
        (b) => named(b.replaces, a) && !old.some((x) => x.kind === b.kind && named(b.replaces, x))
      );
    if (!next) return a;
    left.splice(left.indexOf(next), 1);
    return {
      ...next,
      places: [...new Set([...a.places, ...next.places])],
      replaces: a.replaces || next.replaces,
    };
  });
  return [...kept, ...left];
}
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
      if (asked || old.status !== '합의')
        Object.assign(old, text, all, { adds: mergeAdds(old.adds, text.adds) });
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
/**
 * 새 자료의 내용을 어디에 둘지 정한다. 바꾼다는데 어느 합의인지 하나로 정할 수 없는
 * 내용은 미확정으로 두고 그 번호를 open으로 돌려준다. 앱이 정한 것은 said로 알린다.
 */
export function relateNotes(changed: Related[], before: Note[]) {
  const said: string[] = [];
  const open = new Set<string>();
  const notes = changed.map(({ relation, ...n }) => {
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
      adds: mergeAdds(n.adds, text.adds),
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
/** 보류한 내용이나 아직 정해지지 않은 내용에서 나왔는지. */
export const isWaiting = (refs: string[], notes: Note[], open: Set<string>) => {
  const waiting = proposalRefs(notes);
  return refs.some((r) => waiting.has(r) || open.has(r));
};
export const versionName = (v: Pick<DemoVersion, 'round' | 'number'>) =>
  v.round + '차 시연 v' + v.number;
