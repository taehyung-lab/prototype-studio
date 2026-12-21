import { notesOf, version, type Comment, type Meeting, type Version } from './meeting';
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
export function reviewRequest(
  m: Meeting,
  ids: string[],
  request: string,
  kind: Version['kind'],
  live: boolean,
  checkIds: string[] = []
) {
  const base = m.versions.at(-1);
  return {
    meetingId: m.id,
    // 미확정·요청 기록·확인·공유 항목은 개발자가 넣지 않는 한 시연 대상에서 뺀다.
    meeting: { ...notesOf(m), points: m.points.filter(inDemo) },
    revision: m.revision,
    base: base
      ? { version: m.versions.length, notes: base.notes, html: base.source ?? prototypeHtml(base) }
      : null,
    feedback: selectedFeedback(m, ids).map((c) => ({
      id: c.id,
      scope: scope(c),
      target: c.position ? c.target : '화면 전체',
      position: c.position,
      elements: c.context?.elements ?? [],
      capture: c.context?.capture,
      text: c.text,
      replies: c.replies,
    })),
    checklist: openChecks(m).filter((c) => checkIds.includes(c.id)),
    request,
    settings: { kind, live: kind === 'refund' && live },
  };
}
const titles = { refund: '환불 관리', signup: '회원 가입', check: '요구사항 점검표' };
export function createRevision(
  m: Meeting,
  ids: string[],
  request: string,
  kind: Version['kind'],
  live: boolean
) {
  const next = version(m, request, kind, live);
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
    feedbackIds: selectedFeedback(m, ids).map((c) => c.id),
  };
}
