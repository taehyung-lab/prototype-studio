import type { Point } from './meeting';
import { sameText } from './organize-minutes';
import { inDemo } from './requirements';

/**
 * 다음 회의가 바꾼 결정의 재확인. review가 있으면 아직 확인하지 않은 항목이며, 고를 때까지 시연을 만들지 않는다.
 * 확인은 그때의 문구와 근거에만 유효하다. 새 제안이나 충돌이 오면 정리(organize-minutes)가 review를 다시 붙인다.
 */
export const decisionChoices = {
  adopt: '제안 채택',
  keep: '현재 내용 유지',
  exclude: '이번 시연에서 제외',
} as const;
export type DecisionChoice = keyof typeof decisionChoices;

export const unresolvedPoints = (points: Point[]) => points.filter((p) => p.review);

export function requireResolved(points: Point[]) {
  const open = unresolvedPoints(points);
  if (open.length)
    throw Error(
      '확인하지 않은 변경 ' +
        open.length +
        '건(' +
        open.map((p) => p.id).join(', ') +
        ')을 먼저 선택해 주세요.'
    );
}

/** 저장하기 전의 선택. 고를 때 본 내용(seen)을 함께 기억한다. */
export type Selection = { choice: DecisionChoice; seen: string };
/** 선택할 때 화면에 보이는 현재 값·제안·근거·이유. 저장소가 필드 순서를 바꿔도 같은 값이 되게 순서를 정해 둔다. */
const seenContent = ({
  text,
  status,
  scope,
  refs,
  owner,
  included,
  review,
  proposal: next,
}: Point) =>
  JSON.stringify([
    [text, status, scope, refs, owner, included, review],
    next && [next.text, next.status, next.scope, next.refs, next.owner, next.quote],
  ]);
export const chooseFor = (p: Point, choice: DecisionChoice): Selection => ({
  choice,
  seen: seenContent(p),
});
/** 지금 내용에 유효한 선택. 고른 뒤 현재 값이나 제안, 근거가 바뀌었으면 선택하지 않은 것으로 본다. */
export const choiceFor = (p: Point, selection?: Selection) =>
  selection?.seen === seenContent(p) ? selection.choice : undefined;

/** 제안을 채택한 뒤 옛 근거로 볼 줄. 제안의 근거 중 새 줄은 빼고, 이전 결정으로 되돌리면 그 결정의 줄도 뺀다. */
function pastRefsAfter(current: Point, proposed: string[] = []) {
  const past = current.pastRefs ?? [];
  const old = [...new Set([...past, ...(current.refs ?? [])])];
  const isLive = (ref: string) => old.includes(ref) && !past.includes(ref);
  let supporting = proposed.filter((ref, i) => !old.includes(ref) || (i === 0 && !isLive(ref)));
  if (!supporting.length) supporting = proposed.slice(0, 1);
  return old.filter((ref) => !supporting.includes(ref));
}
/**
 * adopt는 제안한 문구·근거·상태로 바꾼다. 시연에 직접 넣은 선택은 이전 내용에 대한 것이라 함께 지운다.
 * keep은 현재 내용을 남긴다. 무엇을 고르든 개발자 결정이므로 다시 정리해도 확인 없이 바뀌지 않는다.
 * exclude는 결론을 내리지 않고 보류로 두어 결정 필요 목록에 남긴다.
 * 고른 뒤에도 시연에 들어가지 않는 항목은 정할 내용이 남은 것이므로 이유를 질문으로 옮긴다.
 */
export function resolvePoint(p: Point, choice: DecisionChoice): Point {
  const { review, proposal, ...current } = p;
  if (!review) return p;
  const { quote: _quote, ...proposed } = proposal ?? {};
  const next: Point =
    choice === 'adopt' && proposal
      ? {
          ...current,
          owner: undefined,
          included: undefined,
          wording: undefined,
          ...proposed,
          ...(!sameText(proposal.text, current.text) && {
            pastRefs: pastRefsAfter(current, proposal.refs),
          }),
        }
      : {
          ...current,
          ...(choice === 'exclude' && { scope: '보류' as const }),
        };
  return { ...next, decidedByDeveloper: true, question: inDemo(next) ? undefined : review };
}
