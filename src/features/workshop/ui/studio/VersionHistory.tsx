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
      {!!v.omitted?.length && (
        <details className="notice">
          <summary>만들 때 보내지 못한 자료 {v.omitted.length}건</summary>
          {v.omitted.map((item, i) => (
            <p key={i}>{item}</p>
          ))}
        </details>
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
        {!items.length && !v.request && !v.marks?.length && !v.materials?.length && (
          <p>기록된 추가 요청이 없습니다.</p>
        )}
      </details>
    </div>
  );
}
