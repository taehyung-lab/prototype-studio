import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import {
  chooseFor,
  choiceFor,
  decisionChoices,
  resolvePoint,
  unresolvedPoints,
  type DecisionChoice,
  type Selection,
} from '../model/decision';
import type { Meeting, Point, Source } from '../model/meeting';
import { evidenceLine } from '../model/organize-minutes';
import { statusOf } from '../model/requirements';

/**
 * 다음 회의가 바꾸려는 결정을 이전 내용·제안·원문 인용으로 나란히 보여 주고 고르게 한다.
 * 회의 조회와 시연 만들기 창이 함께 쓴다. 모두 고르면 시연을 만들 수 있다.
 */
export function DecisionReview({
  m,
  save,
  blocked = false,
}: {
  m: Meeting;
  save: (next: Meeting) => Promise<boolean>;
  /** 저장하지 않은 내용 수정이 있으면 먼저 저장하거나 지워야 한다. */
  blocked?: boolean;
}) {
  // 고른 뒤 자료를 덧붙여 제안이 바뀌면 이전 선택은 쓰지 않는다. 표시와 저장 모두 choiceFor로 확인한다.
  const [selections, select] = useState<Record<string, Selection>>({});
  const chosenFor = (p: Point) => choiceFor(p, selections[p.id]);
  const [busy, setBusy] = useState(false);
  const open = unresolvedPoints(m.points);
  if (!open.length) return null;
  const chosen = open.filter(chosenFor).length;
  async function apply() {
    setBusy(true);
    const points = m.points.map((p) => {
      const choice = chosenFor(p);
      return choice ? resolvePoint(p, choice) : p;
    });
    if (await save({ ...m, points, revision: m.revision + 1 })) select({});
    setBusy(false);
  }
  return (
    <section className="stack decision-review noprint" aria-label="확인할 변경">
      <b>확인할 변경 {open.length}건</b>
      <p>고를 때까지 새 시연을 만들지 않습니다. 원문 인용의 뜻이 제안과 맞는지 확인하세요.</p>
      {open.map((p) => (
        <div className="source" role="group" aria-label={p.id + ' 확인'} key={p.id}>
          <b>{p.id}</b> {p.review}
          <Content label="현재" point={p} sources={m.sources} />
          {p.proposal && (
            <>
              <Content label="제안" point={p.proposal} sources={m.sources} />
              {p.proposal.quote && (
                <p>
                  AI가 고른 인용 · “{p.proposal.quote}”
                  {!p.proposal.refs?.length && ' · 원문 위치를 확인하지 못했습니다'}
                </p>
              )}
            </>
          )}
          <div className="tools wrap">
            {(Object.keys(decisionChoices) as DecisionChoice[])
              .filter((choice) => choice !== 'adopt' || p.proposal)
              .map((choice) => (
                <Button
                  key={choice}
                  type="button"
                  size="sm"
                  disabled={busy || blocked}
                  variant={chosenFor(p) === choice ? 'default' : 'outline'}
                  aria-pressed={chosenFor(p) === choice}
                  onClick={() => select((prev) => ({ ...prev, [p.id]: chooseFor(p, choice) }))}
                >
                  {decisionChoices[choice]}
                </Button>
              ))}
          </div>
        </div>
      ))}
      {blocked && <p role="alert">작성 중인 수정 내용을 먼저 저장하거나 초안을 삭제하세요.</p>}
      <Button type="button" disabled={busy || blocked || !chosen} onClick={() => void apply()}>
        선택한 {chosen}건 저장
      </Button>
    </section>
  );
}

function Content({
  label,
  point,
  sources,
}: {
  label: string;
  point: Pick<Point, 'text' | 'status' | 'scope' | 'refs'>;
  sources: Source[];
}) {
  return (
    <div>
      <small>
        {label} · {[statusOf(point), point.scope].filter(Boolean).join(' · ')}
      </small>
      <div>{point.text}</div>
      {point.refs?.map((ref) => (
        <small className="evidence" key={ref}>
          <b>{ref}</b> {evidenceLine(sources, ref)}
        </small>
      ))}
    </div>
  );
}
