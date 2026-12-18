import type { Source, TeamNote } from '../../model/meeting';
import { evidenceLine, unknownTeam } from '../../model/organize-minutes';

/**
 * 근거 줄. AI 정리 항목(refs가 있는 항목)만 표시한다. 직접 쓴 항목은 refs가 없다.
 * 원문에 없는 줄만 가리키면 '근거 확인 안 됨'으로 알린다.
 */
export function Evidence({ refs, sources }: { refs?: string[]; sources: Source[] }) {
  if (!refs) return null;
  const lines = refs.flatMap((ref) => {
    const line = evidenceLine(sources, ref);
    return line ? [{ ref, line }] : [];
  });
  if (!lines.length) return <small className="evidence unverified">근거 확인 안 됨</small>;
  return (
    <>
      {lines.map(({ ref, line }) => (
        <small className="evidence" key={ref} title={ref + ' ' + line}>
          <b>{ref}</b> {line}
        </small>
      ))}
    </>
  );
}

/** 팀별로 원하는 것과 이해한 방향. 팀을 알 수 없는 발언은 '팀 확인 필요' 칸에 모은다. */
export function TeamNotes({ notes, sources }: { notes: TeamNote[]; sources: Source[] }) {
  return (
    <div className="team-notes">
      {notes.map((t) => (
        <div
          role="region"
          key={t.team}
          aria-label={t.team}
          className={'team ' + (t.team === unknownTeam ? 'unknown' : '')}
        >
          <h3>{t.team}</h3>
          {!t.items.length && <p className="muted">정리된 내용 없음</p>}
          {t.items.map((item, i) => (
            <div className="team-item" key={i}>
              <p>{item.text}</p>
              <Evidence refs={item.refs} sources={sources} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
