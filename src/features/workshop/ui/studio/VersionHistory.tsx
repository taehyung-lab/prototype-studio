import type { Meeting } from '../../model/meeting';
import { compareDemos } from '../../model/demo-diff';
import { scope, scopeNames, type RequestedItem } from '../../model/revision';

/** 버전 이름 옆에 쓰는 실제 비교 결과. AI가 쓴 설명은 바뀌었다는 증거가 아니므로 쓰지 않는다. */
export function versionLabel(m: Meeting, n: number) {
  const v = m.versions[n - 1]!;
  const base = v.base ?? n - 1;
  const previous = m.versions[base - 1];
  if (!previous) return '최초 생성';
  const { state, changes, links } = compareDemos(previous, v);
  if (state === 'same' && links.length)
    return 'v' + base + ' 화면과 같음 · 요구사항 연결 ' + links.length + '곳 변경';
  if (state === 'same') return 'v' + base + ' 화면과 차이 없음';
  if (state === 'unknown') return 'v' + base + ' 화면과 비교 불가';
  return 'v' + base + '에서 ' + (changes.length ? changes.length + '곳 달라짐' : '스타일 변경');
}
export function VersionHistory({ m, n }: { m: Meeting; n: number }) {
  const v = m.versions[n - 1]!;
  // 만든 순간의 요청을 고정해 둔 버전은 그대로 보여 준다. 이전 버전은 지금의 의견에서 찾는다.
  const items: Pick<RequestedItem, 'id' | 'text' | 'target' | 'scope' | 'replies'>[] =
    v.requested?.filter((r) => r.kind === 'comment') ??
    m.comments
      .filter((c) => c.version === n - 1 && v.feedbackIds?.includes(c.id))
      .map((c) => ({ ...c, scope: scope(c) }));
  const attempts = (m.attempts ?? []).filter((a) => a.base === n);
  return (
    <div className="history">
      <b>
        v{n} · {versionLabel(m, n)}
      </b>
      {v.createdAt && (
        <time dateTime={v.createdAt}>{new Date(v.createdAt).toLocaleString('ko-KR')}</time>
      )}
      {!!v.omitted?.length && (
        <details className="notice">
          <summary>만들 때 보내지 않았거나 확인하지 못한 자료 {v.omitted.length}건</summary>
          {v.omitted.map((item, i) => (
            <p key={i}>{item}</p>
          ))}
        </details>
      )}
      <details key={n}>
        <summary>버전 기록</summary>
        <p>
          {n > 1 ? 'v' + (v.base ?? n - 1) + '에서 생성 · ' : ''}회의 정리 {v.revision}판
        </p>
        {v.request && <div className="original">{v.request}</div>}
        {items.map((c) => (
          <div className="source" key={c.id}>
            <small>
              {c.scope && scopeNames[c.scope] + ' · '}
              {c.target}
            </small>
            <div>{c.text}</div>
            {c.replies?.map((r, i) => (
              <p className="reply" key={i}>
                {r}
              </p>
            ))}
          </div>
        ))}
        {v.marks?.map((k) => (
          <div className="source" key={k.label}>
            <small>화면 표시 · {k.target}</small>
            <div>
              {k.label} {k.note}
            </div>
          </div>
        ))}
        {v.materials?.length ? (
          <div className="source">
            <small>요청 자료 {v.materials.length}개</small>
            {v.materials.map((item, i) => (
              <div key={i}>
                {item.image && <img alt={item.name + ' 미리보기'} src={item.image} />}
                {item.link ? (
                  <a href={item.link} target="_blank" rel="noreferrer">
                    {item.name}
                  </a>
                ) : (
                  item.name
                )}
              </div>
            ))}
          </div>
        ) : null}
        {attempts.map((a) => (
          <div className="source" key={a.at}>
            <small>
              화면이 같아 버전으로 남기지 않은 시도 · {new Date(a.at).toLocaleString('ko-KR')}
            </small>
            {a.requested.map((r) => (
              <div key={r.id}>{r.text}</div>
            ))}
          </div>
        ))}
        {!items.length && !v.request && !v.marks?.length && !v.materials?.length && (
          <p>기록된 추가 요청이 없습니다.</p>
        )}
      </details>
    </div>
  );
}
