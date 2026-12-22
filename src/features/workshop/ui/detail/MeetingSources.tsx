import { ArrowUpRight, ChevronDown, FileText, Link2, Paperclip, NotebookPen } from 'lucide-react';
import type { Source } from '../../model/meeting';
import { sourceLabel } from '../../model/organize-minutes';

export function MeetingSources({ sources, ai }: { sources: Source[]; ai?: boolean }) {
  const bodies = sources.filter((s) => s.body.trim());
  const images = sources.filter((s) => s.image);
  const links = sources.filter((s) => s.link && !s.image && !s.body.trim());
  return (
    <aside className="noprint materials" aria-label="원본 및 참고 자료">
      <h2>
        <Paperclip size={18} />
        원본 및 참고 자료
      </h2>
      {bodies.length > 0 && (
        <p className="material-label">
          {ai ? 'AI 정리에 사용한 본문' : '등록한 본문'} {bodies.length}건
        </p>
      )}
      {bodies.map((s, i) => {
        const note = s.name === '회의 내용';
        const kind = note
          ? '직접 입력'
          : s.link
            ? 'Notion'
            : s.name === '참고 문서 본문'
              ? '참고 문서'
              : '첨부 문서 · 추출한 텍스트';
        const preview = s.body.trim().replace(/\s+/g, ' ');
        return (
          <div className="material" key={i}>
            <details>
              <summary>
                <span className="material-title">
                  {note ? <NotebookPen size={17} /> : <FileText size={17} />}
                  <b>{s.name}</b>
                </span>
                <span className="material-info">
                  <b>{sourceLabel(s, sources.indexOf(s))}</b> · {kind} ·{' '}
                  {s.body.length.toLocaleString('ko-KR')}자{s.added && ' · ' + s.added + ' 추가'}
                  {s.gaps?.map((gap) => ' · ' + gap)}
                  {s.sheets?.map((x) => x.hidden && ' · 숨김 시트 ' + x.name)}
                  {s.lookup?.map((name) => ' · 값만 찾기 ' + (name || '문서 전체'))}
                </span>
                <span className="excerpt">
                  {preview.slice(0, 100)}
                  {preview.length > 100 ? '…' : ''}
                </span>
                <span className="material-toggle">
                  <ChevronDown size={14} />
                  <span className="closed-label">본문 전체 보기</span>
                  <span className="open-label">본문 접기</span>
                </span>
              </summary>
              <div className="original" tabIndex={0}>
                {s.body}
              </div>
            </details>
            {s.link && (
              <a href={s.link} target="_blank" rel="noreferrer" title={s.link}>
                노션 원문 열기 <ArrowUpRight size={15} />
              </a>
            )}
          </div>
        );
      })}
      {images.map((s, i) => (
        <details className="material" key={'image' + i}>
          <summary>{s.name} · 시안 이미지</summary>
          <img alt={s.name} src={s.image} />
        </details>
      ))}
      {links.length > 0 && <p className="material-label">링크만 저장 · 본문 미포함</p>}
      {links.map((s, i) => (
        <div className="material" key={i}>
          <a href={s.link} target="_blank" rel="noreferrer" title={s.link}>
            <Link2 size={16} />
            {s.name}
            <ArrowUpRight size={15} />
          </a>
          <span className="material-info">{s.link}</span>
        </div>
      ))}
    </aside>
  );
}
