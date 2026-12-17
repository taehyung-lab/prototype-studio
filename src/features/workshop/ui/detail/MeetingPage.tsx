import { Textarea } from '@/shared/ui/textarea';
import { Input } from '@/shared/ui/input';
import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import { RecordView } from '@/shared/ui/web-kit/detail';
import { useMeeting } from '../../model/use-workshop';
import { type Meeting, type Notes, notesOf, point } from '../../model/meeting';
import { exportNotes } from '../download';
import { WorkshopLayout } from '../WorkshopLayout';
import { GenerateDialog } from '../GenerateDialog';
import { Studio } from '../studio/Studio';
import { Download, Pencil, Play, Plus, X } from 'lucide-react';

export type Actions = { m: Meeting; save: (next: Meeting) => Promise<boolean>; show: () => void };
export function MeetingPage({
  id,
  studio,
  back,
  detail,
  show,
}: {
  id: string;
  studio: boolean;
  back: () => void;
  detail: () => void;
  show: () => void;
}) {
  const { state, save, error } = useMeeting(id);
  return (
    <WorkshopLayout
      wide={studio}
      back={studio ? detail : back}
      label={studio ? '회의 조회' : '회의 목록'}
    >
      {error && <p role="alert">{error}</p>}
      <RecordView
        state={state}
        missing={<p>회의를 찾을 수 없습니다. 같은 브라우저에서 열어 주세요.</p>}
      >
        {(m) =>
          !m ? (
            <p>회의를 찾을 수 없습니다.</p>
          ) : studio && m.versions.length ? (
            <Studio m={m} save={save} show={detail} />
          ) : (
            <Detail m={m} save={save} show={show} />
          )
        }
      </RecordView>
    </WorkshopLayout>
  );
}
function Detail({ m, save, show }: Actions) {
  const draftKey = 'studio:edit:' + m.id + ':' + m.revision;
  const [draft, setDraft] = useState<Notes | null>(() =>
    JSON.parse(sessionStorage.getItem(draftKey) ?? 'null')
  );
  function edit(value: Notes | null) {
    if (value) sessionStorage.setItem(draftKey, JSON.stringify(value));
    else sessionStorage.removeItem(draftKey);
    setDraft(value);
  }
  const [generate, setGenerate] = useState(location.hash === '#generate');
  const [menu, toggle] = useState(false);
  const latest = m.versions.at(-1);
  const changed = latest && latest.revision !== m.revision;
  if (draft)
    return (
      <form
        className="stack narrow"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await save({ ...m, ...draft, revision: m.revision + 1 })) edit(null);
        }}
      >
        <h1>내용 수정</h1>
        <label>
          회의 제목
          <Input
            required
            value={draft.title}
            onChange={(e) => edit({ ...draft, title: e.target.value })}
          />
        </label>
        <label>
          회의일
          <Input
            type="date"
            required
            value={draft.date}
            onChange={(e) => edit({ ...draft, date: e.target.value })}
          />
        </label>
        <label>
          핵심 요약
          <Textarea
            required
            value={draft.summary}
            onChange={(e) => edit({ ...draft, summary: e.target.value })}
          />
        </label>
        {draft.points.map((p, i) => (
          <div key={p.id} className="tools">
            <label className="grow">
              요구사항 {i + 1}
              <Textarea
                required
                value={p.text}
                onChange={(e) =>
                  edit({
                    ...draft,
                    points: draft.points.map((x) =>
                      x.id === p.id ? { ...x, text: e.target.value } : x
                    ),
                  })
                }
              />
            </label>
            <Button
              variant="ghost"
              type="button"
              aria-label={'요구사항 ' + (i + 1) + ' 삭제'}
              disabled={draft.points.length === 1}
              onClick={() => edit({ ...draft, points: draft.points.filter((x) => x.id !== p.id) })}
            >
              <X />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          onClick={() => edit({ ...draft, points: [...draft.points, point()] })}
        >
          <Plus />
          항목 추가
        </Button>
        <label>
          팀별 업무 및 담당자
          <Textarea
            value={draft.tasks}
            onChange={(e) => edit({ ...draft, tasks: e.target.value })}
          />
        </label>
        <label>
          확인할 사항
          <Textarea
            value={draft.questions}
            onChange={(e) => edit({ ...draft, questions: e.target.value })}
          />
        </label>
        <div className="tools end">
          <Button type="button" variant="outline" onClick={() => edit(null)}>
            취소
          </Button>
          <Button
            type="submit"
            disabled={
              ![draft.title, draft.summary, ...draft.points.map((p) => p.text)].every((x) =>
                x.trim()
              )
            }
          >
            수정 저장
          </Button>
        </div>
      </form>
    );
  return (
    <>
      <header>
        <div>
          <p>
            {m.date} ·{' '}
            {m.revision > 1
              ? '수정본'
              : !['refund', 'signup'].includes(m.id)
                ? '원문 기반 초안'
                : '예시 회의'}
          </p>
          <h1>{m.title}</h1>
        </div>
        <div className="tools noprint">
          <Button variant="outline" onClick={() => edit(notesOf(m))}>
            <Pencil />
            내용 수정
          </Button>
          <Button variant="outline" aria-expanded={menu} onClick={() => toggle(!menu)}>
            <Download />
            문서 다운로드
          </Button>
          {latest && (
            <Button onClick={show}>
              <Play />
              시연 열기
            </Button>
          )}
          {(!latest || changed) && (
            <Button onClick={() => setGenerate(true)}>
              {latest ? '새 시연 만들기' : '시연 만들기'}
            </Button>
          )}
        </div>
      </header>
      {menu && (
        <div className="tools end noprint">
          {(['PDF', 'Word', 'Markdown'] as const).map((f) => (
            <Button
              variant="outline"
              key={f}
              onClick={() => {
                exportNotes(m, f);
                toggle(false);
              }}
            >
              {f === 'PDF' ? 'PDF로 인쇄' : f}
            </Button>
          ))}
        </div>
      )}
      {changed && (
        <p className="notice noprint">
          기존 시연은 수정 전 내용입니다. 새 시연을 만들어 변경 사항을 확인하세요.
        </p>
      )}
      {!['refund', 'signup'].includes(m.id) && m.revision === 1 && (
        <p className="notice noprint">
          AI 미연결 · 첫 두 줄을 요약으로, 최대 8줄을 요구사항 후보로 옮겼습니다. 원문과 비교한 뒤
          수정하세요.
        </p>
      )}
      <div className="reading">
        <div>
          <section>
            <h2>핵심 요약</h2>
            <div className="lead">{m.summary}</div>
          </section>
          <section>
            <h2>요구사항</h2>
            {m.points.map((p, i) => (
              <div className="requirement" id={'point-' + p.id} key={p.id}>
                <strong>{String(i + 1).padStart(2, '0')}</strong>
                <div>{p.text}</div>
              </div>
            ))}
          </section>
          <section>
            <h2>팀별 업무 및 담당자</h2>
            <div>{m.tasks || '미정'}</div>
          </section>
          <section>
            <h2>확인할 사항</h2>
            <div>{m.questions || '없음'}</div>
          </section>
        </div>
        <aside className="noprint">
          <h2>원본 및 참고 자료</h2>
          {m.sources.map((s, i) =>
            s.link ? (
              <div className="source" key={i}>
                <a href={s.link} target="_blank" rel="noreferrer">
                  {s.name}
                </a>
                <p>링크만 저장됨</p>
              </div>
            ) : (
              <details key={i}>
                <summary>{s.name}</summary>
                <div className="original">{s.body}</div>
              </details>
            )
          )}
        </aside>
      </div>
      {generate && (
        <GenerateDialog m={m} save={save} show={show} close={() => setGenerate(false)} />
      )}
    </>
  );
}
