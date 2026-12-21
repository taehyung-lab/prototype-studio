// 합의 추적표의 분류. 회의에서 나온 항목이 어디까지 정해졌는지(합의 상태)와
// 개발 기획 문서에 들어갔는지(기획 반영)를 나눈다. AI가 제안하고 앱이 근거 줄로 검증하며, 개발자가 고칠 수 있다.

/** 합의: 양 팀이 정함 / 방향만 합의: 세부 미정 / 미확정: 결정 대기 / 요청 기록: 요청만 있고 합의 문구 없음 / 확인·공유: 결정이 아닌 공유 */
export const agreementStates = ['합의', '방향만 합의', '미확정', '요청 기록', '확인·공유'] as const;
export type AgreementState = (typeof agreementStates)[number];
/** 시연에 기본으로 넣는 상태. 나머지는 개발자가 직접 넣을 때만 시연 대상이 된다. */
export const shownByDefault = (state: AgreementState) =>
  state === '합의' || state === '방향만 합의';
/** 근거 줄 없이는 둘 수 없는 상태. 근거가 없으면 앱이 '미확정'으로 낮춘다. */
export const needsEvidence = shownByDefault;
/** 다음에 누가 정해야 하는 항목: 추적표의 '결정 필요' 목록. */
export const needsDecision = (state: AgreementState) =>
  state === '미확정' || state === '방향만 합의';

/** 개발 기획 문서와의 대조. '개발 기획' 자료가 있을 때만 쓴다. */
export const planStates = ['반영', '일부·차이', '확인 안 됨'] as const;
export type PlanState = (typeof planStates)[number];
export type PlanCheck = { state: PlanState; note: string; refs: string[] };
