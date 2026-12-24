import { z } from 'zod';
import {
  adoptProposal,
  changedScreens,
  isHeld,
  mergeNotes,
  menuAnswer,
  missingRefs,
  notesAnswer,
  placeScreens,
  planAnswer,
  relateNotes,
  roundNotesAnswer,
  settleNotes,
  soundTalk,
  soundNotes,
  type ChangeRequest,
  type Demo,
  type Note,
  type NoteText,
  type Report,
  type Screen,
} from '../src/features/demos/model/demo';
import {
  changeSpec,
  editDrawn,
  editsInRound,
  type SpecEdits,
} from '../src/features/demos/model/screen-spec';
import {
  soundAdds,
  valueGone,
  viewItems,
  viewsOf,
  type Drawn,
} from '../src/features/demos/model/source';
import type { Unit } from '../src/features/demos/model/materials';
import type { Problems } from './demo-check';
import {
  about,
  askEdits,
  asPlanned,
  design,
  guard,
  headings,
  openItems,
  paint,
  readViews,
  sourcesOf,
  viewItemsOf,
  viewIds,
  type Tools,
} from './demo-spec';

/**
 * 시연 만들기와 고치기의 순서. 저장은 하지 않는다(demos.ts).
 * 자료에 있는 것만 쓴다. 화면의 항목은 시안에서 읽은 것과 글이 직접 말한 것뿐이고, 앱이 번호로 대조한다.
 * 만들기: 시안의 항목과 자리를 읽고 → 정리글을 쓰고 → 항목마다 하는 일을 설계서에 적고 → 앱이 설계서대로 그려 눌러 본다.
 * 고치기: 무엇을 바꿀지 정하고 → 관련된 묶음의 설계서만 바꾸고 → 앱이 다시 그려 같은 검사를 한다.
 */
const statusGuide =
  'status: 채택된 답변이 무엇을 하기로 했거나 반영했다는 것이면 합의다. 채택됐어도 본문에 재논의, 내부 검토, 추가 확인이 남았으면 방향만 합의나 미확정이다. 양쪽이 합의했다고 적힌 답변은 채택 표시가 없어도 합의다. 질문·답변 형식이 아닌 회의 글은 무엇을 하기로 정했다고 적힌 것만 합의다. 답이 없는 질문이나 요구는 요청, 질문이 아닌 화면 설명이나 안내는 설명이다. ';
const noteGuide =
  '자료의 [ ] 번호를 빠짐없이 다룬다. 같은 결정이면 묶어 refs에 번호를 모두 적고, 문장에 쓴 사실이 다른 번호에서 왔으면 그 번호도 적는다. text는 무엇을 어떻게 하기로 했는지 한두 문장이고 지어내지 않는다. topic은 이 내용이 속한 안건의 짧은 이름이고, 같은 안건이면 같은 이름을 쓴다. teams에는 이 안건을 꺼내거나 맡은 팀을 자료에 적힌 이름 그대로 적고, 적혀 있지 않으면 비운다. 사람 이름은 적지 않는다. talk는 결론까지 오간 의견과 까닭을 한두 문장으로 줄인 것이다. 원문을 그대로 옮기지 않고, 결론만 있으면 비운다. ' +
  statusGuide +
  `screens에는 이 내용이 보이거나 적용되는 화면 id를 전체 화면에서 모두 적는다. 다른 묶음의 화면도 빠뜨리지 않는다.
adds는 시안에 없는 항목을 화면에 두기로 글이나 채택된 답변의 그림이 직접 말한 것이다. quote에는 그렇게 말한 글을 자료에서 이어진 한 부분만 글자 그대로 옮긴다. 업무, 이관, 정책, 동작만 말하고 화면의 항목을 말하지 않았으면 비운다. 이미 시안에 있으면 적지 않는다. 시안이 있는 화면에는 합의한 것만 적는다. 시안이 없는 화면은 글이 말한 제목, 칸, 열, 버튼이 모두 adds가 된다. adds의 places에는 글과 답변 그림이 가리킨 바로 그 시안의 번호를 적는다. 모든 페이지처럼 화면 전체를 말했거나 시안이 없는 화면이면 화면 id를 적는다. 답변 그림이 보여 주는 화면이나 팝업이 시안에 없으면 비슷한 다른 시안에 두지 말고 비운다. uses에는 글이 바꾸려는 지금의 조작에서 고르거나 누르는 항목의 이름을 글에 나온 대로 모두 적는다(예: 고른 뒤 확인을 누르는 과정을 줄이자고 했으면 고르는 항목과 확인). 새로 두기만 하면 비운다. replaces는 이 항목 때문에 없어지는 시안 항목의 이름이고 없으면 비운다.`;
const relationGuide =
  ' relation: 기존 정리글과 무관하면 새 내용, 기존 정리글을 그대로 두고 덧붙이면 보완, 기존 정리글의 결정이 더는 맞지 않게 되면 바꿈이다. 보완과 바꿈이면 replaces에 그 정리글의 id를 적고, 새 내용이면 비운다. 바꿈이면 text에 그 정리글에서 그대로인 내용까지 함께 적는다. 받아들이면 이 글이 그 정리글을 대신한다.';

const pictureOrder = (u: Unit) =>
  '첨부 그림 순서: ' + (u.pictures.map((p, i) => i + 1 + '=' + p.of).join(', ') || '없음');
const sourceOf = (units: Unit[]) => units.map((u) => u.text).join('\n');

/**
 * 묶음 하나의 정리글. covered가 다룬 번호는 빼고 묻고, 답에서 빠진 번호만 한 번 더 묻는다.
 * 다음 회차면 agreed가 기존 정리글이고, 새 내용마다 그 글들과 어떤 사이인지도 답하게 한다.
 */
async function writeNotes(
  { ask }: Tools,
  screens: Screen[],
  unit: Unit,
  drawn: Drawn,
  source: string,
  covered: Pick<Note, 'refs' | 'proposals'>[] = [],
  agreed?: Note[]
) {
  type Answer = z.infer<typeof roundNotesAnswer>['notes'][number];
  const notes: (Answer & Pick<NoteText, 'shown' | 'reason' | 'lost'>)[] = [];
  for (let round = 0; round < 2; round++) {
    const missing = missingRefs(unit.refs, [...covered, ...notes]);
    if (!missing.length) break;
    const prompt = `아래 번호의 자료를 정리한다. ${noteGuide}${agreed ? relationGuide : ''}\n전체 화면과 시안: ${screens.map((s) => `\n${s.id} ${s.menu} > ${s.title}${s.from.map((v) => `\n  ${v} (${headings(drawn.items[v])})`).join('')}`).join('')}\n번호: ${missing.join(', ')}\n${pictureOrder(unit)}${guard}${agreed ? `기존 정리글: ${JSON.stringify(agreed.map(({ id, status, text, screens }) => ({ id, status, text, screens })))}\n` : ''}${about(unit)}`;
    const pictures = unit.pictures.map((p) => p.name);
    const answers: Answer[] = agreed
      ? (await ask('정리 ' + unit.id, roundNotesAnswer, prompt, pictures)).notes
      : (await ask('정리 ' + unit.id, notesAnswer, prompt, pictures)).notes.map((n) => ({
          ...n,
          replaces: '',
          relation: '새 내용' as const,
        }));
    for (const n of soundNotes(answers, new Set(unit.refs), screens))
      notes.push(
        soundTalk(
          soundAdds({ ...n, shown: '없음' as const, reason: '' }, source, drawn),
          unit.originals
        )
      );
  }
  return notes;
}
const number = (notes: (NoteText & { replaces: string; relation: string })[]): Note[] =>
  notes.map(({ replaces: _, relation: __, ...n }, i) => ({ ...n, id: 'n' + (i + 1) }));

export async function makeDemo(tools: Tools, units: Unit[]): Promise<Demo> {
  const { ask, progress } = tools;
  const source = sourceOf(units);
  // 시안의 이름은 비어 있거나 뜻이 없을 수 있어, 읽은 내용을 보고 메뉴를 정한다.
  const { items, layout } = await readViews(tools, units, '시안과 글 읽기');
  const plan = async () => {
    const menu = await ask(
      '메뉴',
      menuAnswer,
      `자료를 시연의 업무 화면으로 나눈다. 시안 목록이 있으면 목록·상세·팝업·빈 상태·조건별 시안처럼 같은 화면의 상태는 하나로 묶고 from에 시안 번호를 모두 적는다. 모든 시안이 정확히 한 화면에 들어간다. 시안이 없는 묶음은 글이 화면이나 사람이 하는 업무 순서를 말할 때만 그 화면을 정하고 from은 비운다. 정책이나 안내만 있는 묶음에는 화면을 만들지 않는다. 다른 묶음의 시안을 섞지 않는다. id는 겹치지 않는 영문이다. unit은 묶음 번호, menu는 왼쪽 메뉴의 묶음 이름, title은 화면 이름이다. 괄호 안은 시안에서 읽은 제목과 버튼이고, 시안 이름만으로 알 수 없으면 이것으로 정한다. 흐름도·공통 부품·안내만 있는 시안도 빼지 않고 '참고' 화면으로 묶는다.${guard}` +
        units
          .map((u) =>
            u.screens.length
              ? `### 묶음 ${u.id} · ${u.product}\n${u.screens.map((s) => `${s.id} ${s.label} (${headings(items[s.id])})`).join('\n')}`
              : about(u)
          )
          .join('\n')
    );
    const screens = placeScreens(menu.screens, units);
    const notes = await Promise.all(
      units.map((u) => writeNotes(tools, screens, u, { screens, items }, source))
    );
    return { screens, notes: number(notes.flat()) };
  };
  const { screens, notes } = await plan();
  const demo: Demo = {
    screens,
    base: { tables: [], rules: [], css: '' },
    notes,
    items,
    layout,
    holds: { lists: [], forms: [] },
    specs: {},
    scripts: {},
    problems: [],
    unsure: [],
  };
  if (!screens.length) return demo;
  // 정리가 끝났으면 시연을 기다리지 않고 볼 수 있다.
  tools.partial?.({ ...demo });
  const made = await design(
    tools,
    asPlanned(demo),
    units.filter((u) => screens.some((s) => s.unit === u.id)),
    sourcesOf(demo, units)
  );
  // 검사가 끝나기 전에도 계획표와 만든 화면을 볼 수 있다.
  tools.partial?.(made);
  progress('시안과 맞춰 보고 버튼 눌러 보기');
  const { problems, unsure } = await tools.check(made, source);
  return { ...made, problems: named(problems), unsure };
}

/** 화면은 고치지 않고 글만 바꾼 정리글. 고치지 않은 화면에 새 글이 들어갔다고 하지 않는다. */
const unshown = (before: Note[], notes: Note[], screens: Screen[], fixed: string[]) =>
  notes.map((n): Note => {
    const old = before.find((x) => x.id === n.id);
    const touched = screens.some((s) => n.screens.includes(s.id) && fixed.includes(s.unit));
    if (touched || old?.text === n.text) return n;
    return {
      ...n,
      shown: old && old.shown !== '없음' ? '일부만' : '없음',
      reason: '정리글만 바뀌고 화면은 고치지 않음',
    };
  });

/** 바꿀 것을 알 수 없어 개발자에게 물어야 한다. */
export class NeedsAnswer extends Error {}
const named = (problems: Problems) =>
  Object.entries(problems).flatMap(([unit, found]) => found.map((p) => unit + ' ' + p));

const noEdits: SpecEdits = {
  actions: [],
  conditions: [],
  unique: [],
  waiting: [],
  choices: [],
  enter: false,
  notes: [],
  redo: [],
  texts: [],
  places: [],
};
/** 고르기 전이라 미룬 일. 고르고 나면 이 표시로 찾아 마저 반영한다. */
const putOff = '고르지 않은 내용이 있어 하는 일은 고치지 않음';
/** 설계서 없이 만든 예전 시연은 같은 자료로 설계서를 만들어 옮긴다. 화면 나눔과 정리글은 그대로 둔다. */
async function toSpecs(tools: Tools, before: Demo, units: Unit[]) {
  if (before.specs || !before.screens.length) return { demo: asPlanned(before), moved: false };
  const drawn = await readViews(tools, units, '예전 시연의 시안 읽기');
  const demo = asPlanned({ ...before, ...drawn });
  const mine = units.filter((u) => before.screens.some((s) => s.unit === u.id));
  return { demo: await design(tools, demo, mine, sourcesOf(demo, units)), moved: true };
}

/**
 * 시연을 고친다. added가 있으면 다음 회차 자료다. 새 자료만으로는 이미 합의한 정리글과 그 동작을 바꾸지 않는다.
 * latest의 문제는 이번 요청 탓이 아니므로 막지 않지만, 새 문제가 남으면 시연을 바꾸지 않는다.
 */
export async function changeDemo(
  tools: Tools,
  latest: Demo,
  change: Pick<ChangeRequest, 'text' | 'screen' | 'adopt'>,
  { round, units, added }: { round: number; units: Unit[]; added: Unit[] }
): Promise<{ demo: Demo; summary: string; changed: string[] }> {
  const { ask, progress } = tools;
  const asked = !added.length;
  const everyUnit = [...units, ...added];
  const refs = new Set(everyUnit.flatMap((u) => u.refs));
  const originals = Object.assign({}, ...everyUnit.map((u) => u.originals)) as Unit['originals'];
  // 개발자가 요청한 글도 화면에 둘 수 있는 근거다.
  const source = sourceOf(everyUnit) + '\n' + change.text;
  const { demo: before, moved } = await toSpecs(tools, latest, units);
  let demo = change.adopt
    ? { ...before, notes: adoptProposal(before.notes, change.adopt) }
    : before;
  /** 앱이 정한 것. 사람이 볼 수 있게 버전에 남긴다. */
  const said: string[] = moved
    ? [
        '예전 방식으로 만든 시연이라 같은 자료로 화면을 새로 만든 뒤 고쳤습니다. 전에 요청으로 고친 화면은 정리글에 적힌 것만 이어집니다.',
      ]
    : [];
  const summaries: string[] = [];
  const tasks = new Map<string, string[]>();
  /** 고르기 전이라 고치지 않은 묶음과, 고르기 전에는 근거로 쓸 수 없는 번호. */
  const held = new Set<string>();
  const waiting = new Set<string>();
  const place = before.screens.find((s) => s.id === change.screen);
  if (added.length) {
    const read = await readViews(tools, added, '시안 읽기');
    demo = {
      ...demo,
      items: { ...demo.items, ...read.items },
      layout: { ...demo.layout, ...read.layout },
    };
  }
  progress('바꿀 곳 찾기', 0, added.length || 1);
  // 새 자료가 여러 묶음이면 앞 묶음이 정한 것을 다음 묶음이 보도록 차례로 읽는다.
  for (const [i, unit] of (added.length ? added : [undefined]).entries()) {
    const plan = await ask(
      '바꿀 곳 ' + (unit?.id ?? ''),
      planAnswer,
      `${asked ? '개발자의 수정 요청을 시연에 반영할 계획을 세운다. 요청에 필요한 곳만 바꾼다.' : round + '차 자료를 지금 시연에 반영할 계획을 세운다. 이미 합의한 정리글과 다른 새 내용은 tasks에 넣지 말고 notes에만 replaces와 함께 적는다. 새 자료의 [ ] 번호를 notes에서 빠짐없이 다룬다. ' + noteGuide + relationGuide}
summary: 무엇이 바뀌는지 한두 문장. question: 바꿀 값이나 대상을 알 수 없어 진행할 수 없을 때만 물어볼 말을 쓰고 나머지는 비운다.
notes: 바뀌거나 새로 생긴 정리글. replaces는 바꿀 정리글의 id이고 새 글이면 비운다. ${asked ? 'relation은 새 글이면 새 내용, 아니면 바꿈이고 text에 그대로인 내용까지 함께 적는다. 요청으로 바뀐 글의 refs는 원래 번호를 그대로 쓴다. 화면에 새 항목을 두거나 없애거나 다른 항목으로 바꾸는 요청이면 adds에 적고 quote에는 요청의 글을 그대로 옮긴다. 없애기만 하면 text를 비운다. 요청에 없는 항목은 더하지 않는다. ' : ''}
screens: 새로 만들 화면만. unit은 ${unit?.id ?? '관련된 기존 묶음 번호'}이고 새 시안 번호를 from에 적는다.
tasks: 화면이나 동작이 바뀌는 기존 묶음과 할 일. notes에는 근거가 되는 기존 정리글의 id를, refs에는 근거가 되는 새 자료의 [ ] 번호를 빠짐없이 적는다. 한 요청이 여러 화면에 걸치면(입력하는 화면, 팝업, 결과가 보이는 화면) 모두 적는다.
${guard}${asked ? '수정 요청(보고 있던 화면: ' + (place ? place.id + ' ' + place.title + ', 묶음 ' + place.unit : '없음') + '): ' : '개발자의 안내: '}${change.text || '없음'}
전체 화면: ${JSON.stringify(demo.screens)}
정리글: ${JSON.stringify(demo.notes)}
${unit ? '새 자료:\n' + about(unit) : ''}`,
      unit?.pictures.map((p) => p.name)
    );
    if (plan.question.trim()) throw new NeedsAnswer(plan.question.trim());
    summaries.push(plan.summary);
    const known = new Set(demo.screens.map((s) => s.id));
    const planned = plan.screens.filter((s) => !known.has(s.id));
    const screens = unit
      ? placeScreens(planned, [unit])
      : planned.filter((s) => before.specs[s.unit]);
    // 새 글은 추가한 시안의 화면이 정해진 뒤에 이어진다.
    const all = [
      ...demo.screens,
      ...(unit && !unit.screens.length && !plan.screens.length ? [] : screens),
    ];
    const drawn = { screens: all, items: asked ? {} : demo.items };
    const written = plan.notes.flatMap((n) =>
      soundNotes([{ ...n, shown: '없음' as const, reason: '' }], refs, all).map((kept) =>
        soundTalk(soundAdds(kept, source, drawn), originals)
      )
    );
    // 계획이 빠뜨린 번호도 기존 합의와 비교한 뒤에 무엇을 고칠지 정한다.
    const more = unit
      ? await writeNotes(tools, all, unit, drawn, source, [...demo.notes, ...written], demo.notes)
      : [];
    const related = asked ? undefined : relateNotes([...written, ...more], demo.notes);
    said.push(...(related?.said ?? []));
    const notes = mergeNotes(
      demo.notes,
      related?.notes ?? written.map(({ relation: _, ...n }) => n),
      round,
      asked
    );
    const open = related?.open ?? new Set<string>();
    open.forEach((r) => waiting.add(r));
    demo = { ...demo, screens: all, notes };
    // 기존 합의와 달라 보류한 내용은 화면에도 보내지 않는다.
    for (const t of plan.tasks) {
      if (!before.specs[t.unit]) continue;
      const from = t.refs.filter((r) => unit?.refs.includes(r));
      if (asked || !isHeld({ ...t, refs: from }, notes, open))
        // 요청을 풀어 쓴 말을 함께 주면 그 말을 요청의 글로 옮겨 근거가 틀어진다. 요청은 원문만 준다.
        tasks.set(t.unit, [...(tasks.get(t.unit) ?? []), ...(asked ? [] : [t.what])]);
      else {
        held.add(t.unit);
        said.push(putOff + ': ' + t.what);
      }
    }
    for (const s of asked ? screens : [])
      tasks.set(s.unit, [...(tasks.get(s.unit) ?? []), '새 화면을 만든다: ' + s.title]);
    progress('바꿀 곳 찾기', i + 1, added.length || 1);
  }
  const settledNow = !!change.adopt && !demo.notes.some((n) => n.proposals?.length);
  for (const n of settledNow ? demo.notes.filter((x) => x.reason.includes(putOff)) : [])
    for (const { unit } of demo.screens.filter((s) => n.screens.includes(s.id)))
      tasks.set(unit, [...(tasks.get(unit) ?? []), `미뤘던 정리글 ${n.id} 반영: ${n.text}`]);
  for (const n of demo.notes)
    for (const p of n.proposals ?? []) p.refs.forEach((r) => waiting.add(r));
  const originalsNow = { ...sourcesOf(demo, everyUnit, change.text) };
  // 고르기 전인 내용은 어떤 동작의 근거도 될 수 없다.
  const usable = Object.fromEntries(
    Object.entries(originalsNow).filter(([ref]) => asked || !waiting.has(ref))
  );
  const fresh = added.filter((u) => demo.screens.some((s) => s.unit === u.id));
  if (fresh.length) demo = await design(tools, demo, fresh, usable);
  const changedUnits = everyUnit.filter((u) => tasks.has(u.id) && demo.specs[u.id]);
  if (changedUnits.length) {
    let done = 0;
    progress('설계서 고치기', 0, changedUnits.length);
    const answers = await Promise.all(
      changedUnits.map(async (unit) => {
        const answer = await askEdits(tools, demo, unit, tasks.get(unit.id)!, {
          request: change.text,
          added,
        });
        progress('설계서 고치기', ++done, changedUnits.length);
        return { unit: unit.id, answer };
      })
    );
    const news = new Set(added.flatMap((u) => u.refs).filter((r) => !waiting.has(r)));
    const allowed = answers.map(({ unit, answer }) => {
      if (asked) return { unit, edits: answer };
      const { edits, said: kept } = editsInRound(answer, demo.specs[unit]!, news);
      said.push(...kept);
      return { unit, edits };
    });
    for (const { unit, edits } of allowed)
      demo = {
        ...demo,
        ...editDrawn(
          demo,
          edits,
          asked ? change.text : sourceOf(added),
          Object.values(viewItemsOf(demo, unit)).flat()
        ),
      };
    const specs = { ...demo.specs };
    const reports: Record<string, Report[]> = {};
    for (const { unit, edits } of allowed) {
      specs[unit] = changeSpec(
        edits,
        demo.specs[unit]!,
        viewItemsOf(demo, unit),
        demo.holds,
        viewIds(demo),
        usable
      );
      reports[unit] = edits.notes;
    }
    // 이번에 바꾼 글만 다시 정한다. 나머지 글은 전에 정한 그대로다.
    const touched = new Set(
      demo.notes
        .filter((n) => {
          const old = before.notes.find((x) => x.id === n.id);
          return (
            !old ||
            old.text !== n.text ||
            allowed.some((a) => a.edits.notes.some((x) => x.note === n.id))
          );
        })
        .map((n) => n.id)
    );
    const settled = settleNotes(demo.notes, demo.screens, reports, openItems(specs));
    demo = {
      ...demo,
      specs,
      notes: demo.notes.map((n, i) => (touched.has(n.id) ? settled[i]! : n)),
    };
  }
  // 새 글이 더한 항목은 보이므로, 하는 일을 정하지 않은 버튼이 있으면 묻는다.
  for (const u of held)
    if (!tasks.has(u) && demo.specs[u])
      demo.specs = {
        ...demo.specs,
        [u]: changeSpec(
          noEdits,
          demo.specs[u],
          viewItemsOf(demo, u),
          demo.holds,
          viewIds(demo),
          usable
        ),
      };
  demo = paint(demo);
  // 미룬 글은 더한 항목만 화면에 있다.
  const untouched = new Set(
    demo.screens.flatMap((s) => (held.has(s.unit) && !tasks.has(s.unit) ? [s.id] : []))
  );
  demo.notes = demo.notes.map((n) =>
    before.notes.some((x) => x.id === n.id) || !n.screens.some((s) => untouched.has(s))
      ? n
      : {
          ...n,
          shown: n.adds.length ? '일부만' : '없음',
          reason: (n.adds.length ? '더한 항목은 보이지만 ' : '') + putOff,
        }
  );
  if (asked) demo.notes = unshown(before.notes, demo.notes, demo.screens, [...tasks.keys()]);
  progress('시안과 맞춰 보고 버튼 눌러 보기');
  const checked = await tools.check(demo, source);
  // 요청대로 바꾸면 시안의 값이 안 보일 수 있다. 막지 않고 사람에게 알린다.
  const gone = asked ? named(checked.problems).filter((p) => p.includes(valueGone)) : [];
  const problems = named(checked.problems).filter((p) => !gone.includes(p));
  // 무엇이 없어졌는지는 항상 알린다. 없애 달라고 한 것이 아니면 사람이 알아챌 수 있어야 한다.
  const lost = before.screens.flatMap((s) => {
    const now = new Set(
      viewsOf(s)
        .flatMap((v) => viewItems(demo, v))
        .map((x) => x.id)
    );
    const names = viewsOf(s)
      .flatMap((v) => viewItems(before, v))
      .filter((x) => !now.has(x.id))
      .map((x) => `${x.kind} ${x.text}`);
    return names.length
      ? [`${s.menu} > ${s.title}: 화면에서 없어진 항목 — ${[...new Set(names)].join(', ')}`]
      : [];
  });
  const earlier = (before.said ?? []).filter((x) => !settledNow || !x.startsWith(putOff));
  const kept = [...new Set([...earlier, ...said])];
  const next = {
    ...demo,
    problems,
    said: kept,
    unsure: [...kept, ...lost, ...gone.map((p) => p.replace(/^\S+ /, '')), ...checked.unsure],
  };
  if (asked && !moved && problems.some((p) => !latest.problems.includes(p)))
    throw Object.assign(Error('worse'), { code: 'worse' });
  const changed = [
    ...(moved ? next.screens : changedScreens(before, next)).map(
      (s) => '화면 · ' + s.menu + ' > ' + s.title
    ),
    ...next.notes
      .filter((n) => before.notes.find((x) => x.id === n.id)?.text !== n.text)
      .map((n) => '정리글 · ' + n.text),
  ];
  if (asked && !changedScreens(before, next).length && !changed.some((x) => x.startsWith('정리글')))
    throw Object.assign(Error('same'), { code: 'same' });
  return { demo: next, summary: summaries.filter(Boolean).join(' '), changed };
}
