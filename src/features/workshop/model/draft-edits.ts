import type { Agenda } from './ai-schema';
import type { Meeting, Notes } from './meeting';
import { keyedPoints } from './requirements';

/**
 * 등록 초안에서 사용자가 고친 것을 최초 AI 초안과 비교해 남긴다.
 * 여기서 남긴 기록은 문구·요약·순서·삭제를 상세 분석이 덮지 못하게 할 뿐, 근거 없는 안건을 합의로 만들지 않는다.
 */
/** key는 초안 안에서 안건을 구분한다. AI 초안의 안건은 순번이고, 사용자가 추가한 안건은 다른 값이다. */
export type DraftItem = Agenda['items'][number] & { key: string; reason?: string };
export type Draft = Omit<Agenda, 'items'> & { items: DraftItem[]; removed: DraftItem[] };

export const draftItems = (agenda: Agenda): Draft => ({
  ...agenda,
  items: agenda.items.map((item, i) => ({ ...item, key: String(i) })),
  removed: [],
});

export function applyDraft(base: Meeting, agenda: Agenda, draft: Draft): Meeting {
  const original = (item: DraftItem) => agenda.items[Number(item.key)];
  const kept = draft.items.filter((item) => item.text.trim());
  // 문구를 비운 AI 안건도 뺀 것이다. 다시 발견됐을 때 알아보도록 처음 문구로 기록한다.
  const removed = [...draft.removed, ...draft.items.filter((item) => !kept.includes(item))].filter(
    original
  );
  const keys = keyedPoints(
    [...kept.map((i) => i.text), ...removed.map((i) => original(i)!.text)],
    []
  );
  const order = kept.map((i) => i.key);
  const untouched = [
    ...agenda.items.flatMap((_, i) => (order.includes(String(i)) ? [String(i)] : [])),
    ...kept.filter((i) => !original(i)).map((i) => i.key),
  ];
  const userSet = {
    ...(draft.summary !== agenda.summary && { summary: true }),
    ...(order.join() !== untouched.join() && { order: true }),
  };
  return {
    ...base,
    summary: draft.summary,
    points: kept.map((item, i) => ({
      ...keys[i]!,
      status: item.status,
      scope: item.scope,
      // AI 초안의 안건은 아직 근거를 찾지 않았다. 빈 목록으로 두어 '근거 확인 안 됨'으로 보이게 한다.
      ...(original(item) && { refs: [] }),
      ...(original(item)?.text !== item.text && { wording: 'user' as const }),
    })),
    ...(Object.keys(userSet).length && { userSet }),
    ...(removed.length && {
      removed: removed.map((item, i) => ({
        ...keys[kept.length + i]!,
        ...(item.reason?.trim() && { reason: item.reason.trim() }),
      })),
    }),
    ai: true,
  };
}

/** 회의 조회에서 고친 내용. 지운 요구사항과 고친 요약을 다음 정리가 되돌리지 않게 기록한다. */
export function applyNotes(m: Meeting, notes: Notes): Meeting {
  const back = new Set(
    notes.points.filter((p) => p.scope !== '보류' && p.scope !== '제외').map((p) => p.id)
  );
  const deleted = m.points
    .filter((p) => p.text.trim() && !notes.points.some((x) => x.id === p.id))
    .map(({ id, text }) => ({ id, text }));
  const removed = [
    ...(m.removed ?? []).filter((r) => !back.has(r.id) && !deleted.some((d) => d.id === r.id)),
    ...deleted,
  ];
  const summarized = notes.summary !== m.summary;
  return {
    ...m,
    ...notes,
    revision: m.revision + 1,
    removed: removed.length ? removed : undefined,
    ...(summarized && {
      userSet: { ...m.userSet, summary: true },
      summaryProposal: undefined,
    }),
  };
}
