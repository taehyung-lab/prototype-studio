import { agreementStates, needsDecision, type AgreementState, type PlanCheck } from './agreement';
import type { Meeting, Point, Source, Version } from './meeting';
import { evidenceLine, inAgreementDoc, sessionOf, unknownTeam } from './organize-minutes';
import { inDemo, requirementLinks, statusOf } from './requirements';

/** 합의 추적표 한 줄. 회의 조회 화면과 내려받는 합의 시연본이 같은 값을 쓴다. */
export type TrackingRow = {
  id: string;
  text: string;
  status: AgreementState;
  /** 근거 줄이 나온 회차(예: 7회차, 합의서). 근거가 없으면 빈 문자열. */
  session: string;
  owner: string;
  plan?: PlanCheck;
  /** 근거에 합의서 줄이 있다. */
  inAgreementDoc: boolean;
  /** 시연 대상인지(합의·방향만 합의이거나 개발자가 넣음). */
  shown: boolean;
  scope?: Point['scope'];
  review?: string;
  /** 개발자가 고르기 전의 AI 제안과 원문 인용. */
  proposal?: Point['proposal'];
  /** 생성을 막지 않는 미정 질문. */
  question?: string;
  /** 원문에 실제로 있는 근거 줄. refs가 있었는데 비었으면 '근거 확인 안 됨'이다. */
  evidence: { ref: string; line: string }[];
  /** AI 정리 항목이면 true. 직접 쓴 항목은 근거를 표시하지 않는다. */
  hasRefs: boolean;
  /** 이 버전의 시연에서 연결된 화면 위치(data-area 이름). */
  areas: string[];
};

export function trackingRows(points: Point[], sources: Source[], version?: Version) {
  const links = version ? requirementLinks(version) : new Map<string, string[]>();
  return points.map((p): TrackingRow => {
    const evidence = (p.refs ?? []).flatMap((ref) => {
      const line = evidenceLine(sources, ref);
      return line ? [{ ref, line }] : [];
    });
    return {
      id: p.id,
      text: p.text,
      status: statusOf(p),
      session: evidence[0] ? (sessionOf(sources, evidence[0].ref) ?? '') : '',
      owner: p.owner ?? '',
      plan: p.plan,
      inAgreementDoc: inAgreementDoc(sources, p.refs),
      shown: inDemo(p),
      scope: p.scope,
      review: p.review,
      proposal: p.proposal,
      question: p.question,
      evidence,
      hasRefs: p.refs !== undefined,
      areas: links.get(p.id) ?? [],
    };
  });
}

/** 제안 문구와 대조할 인용. 화면과 내려받는 문서가 같은 글을 쓴다. */
export const proposalText = ({ proposal }: Pick<TrackingRow, 'proposal'>) =>
  proposal
    ? '제안 · ' + proposal.text + (proposal.quote ? ' / 원문 “' + proposal.quote + '”' : '')
    : '';

/** 상태별 개수. 추적표 위 요약과 필터에 쓴다. */
export function statusCounts(rows: TrackingRow[]) {
  return agreementStates.map((state) => ({
    state,
    count: rows.filter((r) => r.status === state).length,
  }));
}

/** 기획 차이, 변경 제안, 보류와 미정 사항을 결정 담당별로 묶는다. */
export function decisionGroups(rows: TrackingRow[]) {
  const groups = new Map<string, TrackingRow[]>();
  for (const row of rows.filter(
    (r) =>
      r.review ||
      r.question ||
      r.scope === '보류' ||
      r.scope === '결정 필요' ||
      needsDecision(r.status) ||
      (r.plan && r.plan.state !== '반영')
  )) {
    const owner = row.owner || '담당 미정';
    groups.set(owner, [...(groups.get(owner) ?? []), row]);
  }
  const last = (name: string) => Number(name === '담당 미정' || name === unknownTeam);
  return [...groups]
    .map(([owner, items]) => ({ owner, items }))
    .sort((a, b) => last(a.owner) - last(b.owner));
}

export const meetingRows = (m: Meeting) => trackingRows(m.points, m.sources, m.versions.at(-1));
