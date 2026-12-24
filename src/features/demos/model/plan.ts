import type { Demo, Screen } from './demo';
import { itemText, type Action } from './screen-spec';
import { viewItems, viewsOf } from './source';

const { nameOf } = itemText();
/** 시연 계획표의 한 줄. 화면에서 무엇을 누르면 무엇이 되는지와 그렇게 정한 까닭이다. */
export type PlanRow = { what: string; does: string; because: string };
/** 이름이 같은 항목의 물음을 모은 것. where는 그 물음이 나온 화면이다. */
export type OpenQuestion = { name: string; parts: { question: string; where: string[] }[] };

const because = ({ basis, ref }: Action) =>
  basis === '글' ? '글 ' + ref : basis === '시안' ? '다른 시안' : basis === '이름' ? '이름' : '';

/** 화면마다의 계획표. 같은 일을 하는 항목은 한 줄로 모은다. */
export function planOf(
  demo: Pick<Demo, 'screens' | 'items' | 'notes' | 'specs'>
): Record<string, PlanRow[]> {
  const titleOf = (view: string) => demo.screens.find((s) => viewsOf(s).includes(view))?.title;
  const done = (a: Action, from: Screen) => {
    const to = titleOf(a.to);
    const sets = a.sets.map((s) => `${nameOf(s.field)}${s.value ? ' = ' + s.value : ' 바꾸기'}`);
    const go = !to ? '' : to === from.title ? '같은 화면의 다른 상태' : `‘${to}’ 화면`;
    if (a.do === '화면 열기') return go + ' 열기';
    return [a.do, ...sets].join(' · ') + (go ? ` → ${go}` : '');
  };
  return Object.fromEntries(
    demo.screens.map((s) => {
      const names = new Map(
        viewsOf(s).flatMap((v) => viewItems(demo, v).map((x) => [x.id, x.text || x.kind]))
      );
      const rows = new Map<string, PlanRow & { names: Set<string> }>();
      for (const a of demo.specs?.[s.unit]?.actions ?? []) {
        const mine = a.items.flatMap((id) => names.get(id) ?? []);
        if (!mine.length) continue;
        const row = { does: done(a, s), because: because(a) };
        const key = JSON.stringify(row);
        const same = rows.get(key) ?? { ...row, what: '', names: new Set<string>() };
        mine.forEach((name) => same.names.add(name));
        rows.set(key, same);
      }
      return [
        s.id,
        [...rows.values()].map(({ names: all, ...row }) => ({ ...row, what: [...all].join(', ') })),
      ];
    })
  );
}

/** 정해야 할 것을 항목의 이름으로 모은다. 한 번 답하면 같은 이름의 항목에 함께 적용할 수 있다. */
export function openQuestions(
  demo: Pick<Demo, 'screens' | 'items' | 'notes' | 'specs'>
): OpenQuestion[] {
  const places = new Map<string, { text: string; title: string }>();
  for (const s of demo.screens)
    for (const v of viewsOf(s))
      for (const x of viewItems(demo, v))
        places.set(x.id, { text: nameOf(x.text) || x.text, title: s.title });
  const groups = new Map<string, OpenQuestion>();
  for (const spec of Object.values(demo.specs ?? {}))
    for (const { items, question } of spec.questions) {
      const at = items.flatMap((id) => places.get(id) ?? []);
      const name = [...new Set(at.map((x) => x.text))].sort().join(', ');
      // 항목이 없는 물음은 무엇에 관한 것인지 몰라 모으지 않는다.
      const key = name || question;
      const group = groups.get(key) ?? { name, parts: [] };
      groups.set(key, group);
      const where = at.map((x) => x.title);
      const same = group.parts.find((p) => p.question === question);
      if (same) same.where = [...new Set([...same.where, ...where])];
      else group.parts.push({ question, where: [...new Set(where)] });
    }
  // 한 번 답해 많이 풀리는 것부터 보인다.
  const reach = (g: OpenQuestion) => g.parts.reduce((n, p) => n + Math.max(1, p.where.length), 0);
  return [...groups.values()].sort((a, b) => reach(b) - reach(a));
}

/** 적은 답을 수정 요청의 글로 옮긴다. 답은 묶음 전체의 것이거나 물음마다의 것이다. */
export function answersText(questions: OpenQuestion[], answers: Record<string, string>): string {
  return questions
    .flatMap((q, i) =>
      q.parts.flatMap(({ question, where }, k) => {
        const answer = (answers[`${i}.${k}`] ?? answers[i] ?? '').trim();
        return answer
          ? [`- ${where.length ? `[${where.join(', ')}] ` : ''}${question} 답: ${answer}`]
          : [];
      })
    )
    .join('\n');
}
