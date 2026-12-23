import { Button } from '@/shared/ui/button';
import {
  compareDemos,
  describeChange,
  describeLink,
  diffLines,
  otherChanges,
  otherLinks,
  requestOutcomes,
  type DemoChange,
} from '../../model/demo-diff';
import type { Meeting } from '../../model/meeting';
import type { RequestedItem } from '../../model/revision';

/** 이전 버전과 현재 버전의 같은 곳. 어느 한쪽에 없는 요소면 그쪽 area가 비어 있다. */
export type ComparedPlace = {
  before: number;
  after: number;
  label: string;
  beforeArea?: string;
  afterArea?: string;
};

/**
 * 이 버전에서 실제로 달라진 곳을 요청별로 보여 준다. 판단은 demo-diff가 두 시연을 직접 비교해 내리고,
 * AI가 쓴 설명은 근거로 쓰지 않고 접어 둔다.
 */
export function RevisionResult({
  m,
  n,
  open,
  ask,
  asked,
}: {
  m: Meeting;
  n: number;
  open: (place: ComparedPlace, side: 'before' | 'after') => void;
  /** 차이를 찾지 못한 요청을 다음 수정 요청에 넣는다. 최신 버전에서만 준다. */
  ask?: (item: RequestedItem) => void;
  /** 이미 다음 요청에 들어 있는지. */
  asked?: (item: RequestedItem) => boolean;
}) {
  const v = m.versions[n - 1]!;
  const base = v.base ?? n - 1;
  const previous = m.versions[base - 1];
  if (!previous) return null;
  const diff = compareDemos(previous, v);
  const results = requestOutcomes(diff, v.requested ?? [], v);
  const others = otherChanges(diff, results);
  const links = otherLinks(diff, results);
  const place = (label: string, change?: DemoChange, area?: string): ComparedPlace => ({
    before: base,
    after: n,
    label,
    beforeArea: change ? change.before?.area : area,
    afterArea: change ? change.after?.area : area,
  });
  const jump = (target: ComparedPlace) => (
    <span className="tools">
      {(['before', 'after'] as const).map((side) => (
        <Button
          key={side}
          size="sm"
          variant="outline"
          disabled={!target[`${side}Area`]}
          onClick={() => open(target, side)}
        >
          {side === 'before' ? '이전 화면' : '현재 화면'}
        </Button>
      ))}
    </span>
  );
  const count = (outcome: string) => results.filter((r) => r.outcome === outcome).length;
  return (
    <section className="revision-result" aria-label="수정 결과">
      <b>
        v{base} → v{n}
        {results.length > 0 && ' · 요청 ' + results.length + '건'}
      </b>
      {results.length > 0 && (
        <p>
          {['차이 확인', '연결만 변경', '차이 없음', '비교 불가']
            .filter(count)
            .map((outcome) => outcome + ' ' + count(outcome) + '건')
            .join(' · ')}
        </p>
      )}
      {diff.state !== 'changed' && <p>{diffLines(diff)[0]}</p>}
      {diff.state === 'same' && previous.revision !== v.revision && (
        <p>회의 정리만 달라졌습니다. 고친 요구사항이 화면에 필요한지 확인하세요.</p>
      )}
      {results.length > 0 && (
        <ul>
          {results.map((r) => (
            <li key={r.id}>
              <small>{r.target}</small>
              <div>{r.text}</div>
              <div className="outcome" data-outcome={r.outcome}>
                <b>{r.outcome}</b> · 동작 {r.behavior}
              </div>
              {r.changes.slice(0, 5).map((c, i) => (
                <p key={i}>{describeChange(c)}</p>
              ))}
              {r.links.slice(0, 5).map((l, i) => (
                <p key={'link' + i}>{describeLink(l)}</p>
              ))}
              {r.changes.length > 5 && <p>외 {r.changes.length - 5}곳</p>}
              {(r.changes[0] || r.area) && jump(place(r.text, r.changes[0], r.area))}
              {ask &&
                r.outcome !== '차이 확인' &&
                (asked?.(r) ? (
                  <p>다음 수정 요청에 남겨 두었습니다. 직접 확인해 반영됐으면 지우세요.</p>
                ) : (
                  <Button size="sm" variant="ghost" className="link" onClick={() => ask(r)}>
                    요청에 다시 넣기
                  </Button>
                ))}
            </li>
          ))}
        </ul>
      )}
      {diff.state === 'changed' && (others.length > 0 || diff.style || diff.uncertain) && (
        <details>
          <summary>
            {results.length ? '요청과 연결되지 않은 변경' : '달라진 곳'} {others.length}곳
            {diff.style && ' · 스타일 변경'}
          </summary>
          {others.map((c, i) => (
            <div key={i}>
              <p>{describeChange(c)}</p>
              {jump(place(describeChange(c), c))}
            </div>
          ))}
          {diffLines({ ...diff, changes: [], links: [] }).map((line) => (
            <p key={line}>{line}</p>
          ))}
        </details>
      )}
      {links.map((l, i) => (
        <p key={i}>{describeLink(l)}</p>
      ))}
      {results.length > 0 && diff.state === 'changed' && (
        <p className="hint">
          차이 확인은 화면이 달라졌다는 뜻입니다. 동작은 확인표에서 판단하세요.
        </p>
      )}
      {(v.layout || v.design) && v.summary && (
        <details>
          <summary>AI가 쓴 설명</summary>
          <p>{v.summary}</p>
        </details>
      )}
    </section>
  );
}
