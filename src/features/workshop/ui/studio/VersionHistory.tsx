import type { Meeting } from '../../model/meeting';
import { scope, scopeNames } from '../../model/revision';

export function VersionHistory({ m, n }: { m: Meeting; n: number }) {
  const v = m.versions[n - 1]!;
  const items = m.comments.filter((c) => c.version === n - 1 && v.feedbackIds?.includes(c.id));
  return (
    <div className="history">
      <b>
        v{n} · {v.summary ?? (n === 1 ? '최초 생성' : '이전 시연')}
      </b>
      {v.createdAt && (
        <time dateTime={v.createdAt}>{new Date(v.createdAt).toLocaleString('ko-KR')}</time>
      )}
      <details key={n}>
        <summary>버전 기록</summary>
        <p>
          {n > 1 ? 'v' + (n - 1) + '에서 생성 · ' : ''}회의 정리 {v.revision}판
        </p>
        {v.request && <div className="original">{v.request}</div>}
        {items.map((c) => (
          <div className="source" key={c.id}>
            <small>
              {scopeNames[scope(c)]} · {c.target}
            </small>
            <div>{c.text}</div>
            {c.replies.map((r, i) => (
              <p className="reply" key={i}>
                {r}
              </p>
            ))}
          </div>
        ))}
        {!items.length && !v.request && <p>기록된 추가 요청이 없습니다.</p>}
      </details>
    </div>
  );
}
