import { evidenceOf, evidenceRoom, imagesFor } from './generation-input';
import {
  version,
  type Comment,
  type Mark,
  type Material,
  type Meeting,
  type Point,
  type Version,
} from './meeting';
import { prototypeHtml } from './prototype';
import { inDemo, openChecks } from './requirements';

export function scope(c: Comment) {
  if (!c.position) return 'screen';
  return c.position.w || c.position.h ? 'region' : 'point';
}
export const scopeNames = { screen: '화면 전체', point: '지점', region: '영역' };
export function selectedFeedback(m: Meeting, ids: string[]) {
  return m.comments.filter(
    (c) => c.version === m.versions.length && !c.resolved && ids.includes(c.id)
  );
}
export function needsTarget(text: string) {
  return (
    /(이거|이것|여기|저기|이 부분|이쪽|저 부분|그거)/.test(text) &&
    !/(버튼|제목|목록|합계|금액|체크|주소|입력|약관|표 전체|화면 전체)/.test(text)
  );
}
/**
 * 시연 만들기·수정 요청 하나에 담는 것. 글(request), 화면 표시(marks), 자료(materials),
 * 포함할 운영팀 의견(feedbackIds)과 확인표 항목(checkIds)을 자유롭게 섞는다. 모두 비어 있어도
 * 회의 정리가 바뀐 뒤 다시 만들 수 있으므로 막지 않는다.
 */
export type RevisionDraft = {
  request: string;
  feedbackIds: string[];
  checkIds: string[];
  marks: Mark[];
  materials: Material[];
};
export const emptyDraft: RevisionDraft = {
  request: '',
  feedbackIds: [],
  checkIds: [],
  marks: [],
  materials: [],
};
/** 버전에 남길 요청 자료. 빈 목록은 남기지 않는다. */
export function draftRecord({ marks, materials }: RevisionDraft): Partial<Version> {
  return {
    ...(marks.length ? { marks } : {}),
    ...(materials.length ? { materials } : {}),
  };
}
export function reviewRequest(
  m: Meeting,
  { feedbackIds: ids, request, checkIds, marks, materials }: RevisionDraft,
  kind: Version['kind'],
  live: boolean
) {
  // 미확정·요청 기록·확인·공유 항목은 개발자가 넣지 않는 한 시연 대상에서 뺀다.
  const targets = m.points.filter(inDemo);
  const feedback = selectedFeedback(m, ids).map((c) => ({
    id: c.id,
    scope: scope(c),
    target: c.position ? c.target : '화면 전체',
    position: c.position,
    elements: c.context?.elements ?? [],
    capture: c.context?.capture,
    text: c.text,
    replies: c.replies,
  }));
  const places = marks.map((k) => ({
    label: k.label,
    target: k.target,
    position: k.position,
    elements: k.context?.elements ?? [],
    capture: k.context?.capture,
    note: k.note,
  }));
  const captures = [...feedback, ...places].flatMap((x) => x.capture?.png ?? []);
  const images = imagesFor(m, materials, captures);
  const sent = {
    meetingId: m.id,
    // 할 일·질문·팀별 정리에는 제외하거나 아직 정하지 않은 내용이 섞여 있어 보내지 않는다.
    meeting: {
      title: m.title,
      date: m.date,
      summary: m.summary,
      points: targets.map(({ id, text, status, scope }) => ({ id, text, status, scope })),
    },
    revision: m.revision,
    base: previousDemo(m, targets),
    feedback,
    marks: places,
    materials: images.materials,
    checklist: openChecks(m).filter((c) => checkIds.includes(c.id)),
    request,
    settings: { kind, live: kind === 'refund' && live },
  };
  const { evidence, omitted } = evidenceOf(m, targets, evidenceRoom(sent));
  return { ...sent, evidence, omitted: [...omitted, ...images.omitted] };
}
/**
 * 고칠 기준이 되는 직전 버전. 이전 회의 정리는 옛 결정이 섞이므로 보내지 않고,
 * 문구가 바뀐 항목(changed)과 이제 시연에 넣지 않는 항목(removed)의 키만 알린다.
 */
function previousDemo(m: Meeting, targets: Point[]) {
  const base = m.versions.at(-1);
  if (!base) return null;
  const old = base.notes.points.filter(inDemo);
  const same = old.filter((o) => targets.some((p) => p.id === o.id && p.text === o.text));
  // 점검표 화면은 회의 정리에서 그려지므로 그대로인 항목만으로 다시 그린다.
  const html =
    base.layout || base.design
      ? (base.source ?? prototypeHtml(base))
      : prototypeHtml({ ...base, notes: { ...base.notes, points: same } });
  return {
    version: m.versions.length,
    html,
    changed: targets.filter((p) => !same.some((o) => o.id === p.id)).map((p) => p.id),
    removed: old.filter((o) => !targets.some((p) => p.id === o.id)).map((o) => o.id),
  };
}
const titles = { refund: '환불 관리', signup: '회원 가입', check: '요구사항 점검표' };
export function createRevision(
  m: Meeting,
  draft: RevisionDraft,
  kind: Version['kind'],
  live: boolean
) {
  const next = { ...version(m, draft.request, kind, live), ...draftRecord(draft) };
  const prev = m.versions.at(-1);
  const updates: string[] = [];
  if (!prev) updates.push('최초 생성');
  else {
    if (prev.kind !== kind) updates.push(titles[kind] + ' 시연으로 변경');
    if (kind === 'refund' && (prev.live !== live || prev.kind !== kind))
      updates.push(live ? '선택 즉시 합계 표시' : '승인 창에서만 합계 표시');
    if (prev.revision !== m.revision) updates.push('회의 정리 수정본 사용');
  }
  return {
    ...next,
    source: prototypeHtml(next),
    createdAt: new Date().toISOString(),
    summary: updates.join(' · ') || '동작 변경 없이 요청 기록',
    feedbackIds: selectedFeedback(m, draft.feedbackIds).map((c) => c.id),
  };
}
