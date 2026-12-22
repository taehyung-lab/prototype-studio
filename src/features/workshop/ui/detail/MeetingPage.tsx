import { Textarea } from '@/shared/ui/textarea';
import { Input } from '@/shared/ui/input';
import { useState, useEffect } from 'react';
import { Button } from '@/shared/ui/button';
import { RecordView } from '@/shared/ui/web-kit/detail';
import { useMeeting } from '../../model/use-workshop';
import { type Meeting, type Notes, notesOf } from '../../model/meeting';
import { shownByDefault, agreementStates, type AgreementState } from '../../model/agreement';
import { meetingRows } from '../../model/tracking';
import { statusOf } from '../../model/requirements';
import { addPoint, keyedPoints, usedPoints } from '../../model/requirements';
import { decisionChoices, resolvePoint, type DecisionChoice } from '../../model/decision';
import { applyNotes } from '../../model/draft-edits';
import { analysisState } from '../../model/meeting';
import { partialNotice } from '../../model/generation-input';
import { exportNotes } from '../download';
import { AnalysisPanel } from './AnalysisPanel';
import { WorkshopLayout } from '../WorkshopLayout';
import { DecisionReview } from '../DecisionReview';
import { GenerateDialog } from '../GenerateDialog';
import { MeetingSources } from './MeetingSources';
import { AppendSourceDialog } from './AppendSourceDialog';
import { TeamNotes } from './TeamNotes';
import { AgreementTable } from './AgreementTable';
import { Checkbox } from '@/shared/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Studio } from '../studio/Studio';
import {
  Download,
  Pencil,
  Play,
  Plus,
  X,
  AudioLines,
  ListChecks,
  Users,
  CircleHelp,
  FilePlus2,
  UsersRound,
} from 'lucide-react';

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
        missing={
          <p>
            회의를 찾을 수 없습니다. 원래 브라우저의 회의 목록에서 기존 회의를 가져왔는지 확인해
            주세요.
          </p>
        }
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
  const savedNotes = notesOf(m);
  const [pending, remember] = useState<Notes | null>(() => {
    const raw = sessionStorage.getItem(draftKey);
    return raw && raw !== JSON.stringify(savedNotes) ? JSON.parse(raw) : null;
  });
  const reloadKey = draftKey + ':reload';
  const [draft, setDraft] = useState<Notes | null>(() =>
    sessionStorage.getItem(reloadKey) ? pending : null
  );
  useEffect(() => {
    sessionStorage.removeItem(reloadKey);
    if (!draft || !pending) return;
    const keep = () => sessionStorage.setItem(reloadKey, '1');
    window.addEventListener('pagehide', keep);
    return () => window.removeEventListener('pagehide', keep);
  }, [draft, pending, reloadKey]);
  function edit(value: Notes | null) {
    const dirty = value && JSON.stringify(value) !== JSON.stringify(savedNotes) ? value : null;
    if (dirty) sessionStorage.setItem(draftKey, JSON.stringify(dirty));
    else sessionStorage.removeItem(draftKey);
    remember(dirty);
    setDraft(value);
  }
  const [generate, setGenerate] = useState(false);
  const [append, setAppend] = useState(false);
  const [menu, toggle] = useState(false);
  const latest = m.versions.at(-1);
  const changed = latest && latest.revision !== m.revision;
  // 상세 분석을 마치지 않은 초안은 이어서 분석하는 것이 주 동작이고, 시연은 '초안으로 미리보기'로 만든다.
  const unfinished = ['pending', 'failed'].includes(analysisState(m));
  if (draft)
    return (
      <form
        className="stack narrow"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!pending || (await save(applyNotes(m, draft)))) edit(null);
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
                      x.id === p.id ? { ...x, text: e.target.value, decidedByDeveloper: true } : x
                    ),
                  })
                }
              />
            </label>
            <div className="stack point-meta">
              <Select
                value={statusOf(p)}
                onValueChange={(status) =>
                  status &&
                  edit({
                    ...draft,
                    points: draft.points.map((x) =>
                      x.id === p.id
                        ? { ...x, status: status as AgreementState, decidedByDeveloper: true }
                        : x
                    ),
                  })
                }
              >
                <SelectTrigger aria-label={'요구사항 ' + (i + 1) + ' 합의 상태'}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {agreementStates.map((state) => (
                    <SelectItem key={state} value={state}>
                      {state}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                aria-label={'요구사항 ' + (i + 1) + ' 다음 담당'}
                placeholder="다음 담당"
                value={p.owner ?? ''}
                onChange={(e) =>
                  edit({
                    ...draft,
                    points: draft.points.map((x) =>
                      x.id === p.id
                        ? { ...x, owner: e.target.value || undefined, decidedByDeveloper: true }
                        : x
                    ),
                  })
                }
              />
              <Select
                value={p.scope ?? '자동'}
                onValueChange={(value) =>
                  value &&
                  edit({
                    ...draft,
                    points: draft.points.map((x) =>
                      x.id === p.id
                        ? {
                            ...x,
                            scope: value === '자동' ? undefined : (value as typeof p.scope),
                            decidedByDeveloper: true,
                            included: false,
                          }
                        : x
                    ),
                  })
                }
              >
                <SelectTrigger aria-label={'요구사항 ' + (i + 1) + ' 개발 처리'}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {['자동', '반영', '제외', '보류', '결정 필요'].map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {p.review && (
                <div>
                  {p.review}
                  {p.proposal && <div>제안 · {p.proposal.text}</div>}
                  {(Object.keys(decisionChoices) as DecisionChoice[])
                    .filter((choice) => choice !== 'adopt' || p.proposal)
                    .map((choice) => (
                      <Button
                        key={choice}
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          edit({
                            ...draft,
                            points: draft.points.map((x) =>
                              x.id === p.id ? resolvePoint(x, choice) : x
                            ),
                          })
                        }
                      >
                        {decisionChoices[choice]}
                      </Button>
                    ))}
                </div>
              )}
              {p.scope !== '제외' &&
                p.scope !== '보류' &&
                (!shownByDefault(statusOf(p)) || p.scope === '결정 필요') && (
                  <label className="tools include">
                    <Checkbox
                      aria-label={'요구사항 ' + (i + 1) + ' 시연에 포함'}
                      checked={p.included === true}
                      onCheckedChange={(on) =>
                        edit({
                          ...draft,
                          points: draft.points.map((x) =>
                            x.id === p.id ? { ...x, included: on === true } : x
                          ),
                        })
                      }
                    />
                    {statusOf(p)} · 시연에 포함
                  </label>
                )}
            </div>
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
          onClick={() => edit({ ...draft, points: addPoint(m, draft.points) })}
        >
          <Plus />
          항목 추가
        </Button>
        {draft.teamNotes?.some((t) => t.items.length) && (
          <fieldset className="stack">
            <legend>팀별 정리 · 칸이 틀린 항목은 팀을 바꾸세요</legend>
            {(draft.teamNotes ?? []).flatMap((t) =>
              t.items.map((item, j) => (
                <div className="tools" key={t.team + j}>
                  <span className="grow">{item.text}</span>
                  <Select
                    value={t.team}
                    onValueChange={(team) => {
                      if (!team || !draft.teamNotes) return;
                      const rest = draft.teamNotes.map((x) =>
                        x.team === t.team ? { ...x, items: x.items.filter((_, k) => k !== j) } : x
                      );
                      edit({
                        ...draft,
                        teamNotes: rest.map((x) =>
                          x.team === team ? { ...x, items: [...x.items, item] } : x
                        ),
                      });
                    }}
                  >
                    <SelectTrigger aria-label={item.text + ' 팀'}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(draft.teamNotes ?? []).map((x) => (
                        <SelectItem key={x.team} value={x.team}>
                          {x.team}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))
            )}
          </fieldset>
        )}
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
            {!m.points.length
              ? '링크 등록'
              : m.revision > 1
                ? '수정본'
                : !['refund', 'signup'].includes(m.id)
                  ? m.ai
                    ? unfinished
                      ? 'AI 초안 · 상세 분석 전'
                      : 'Codex 정리본'
                    : '원문 기반 초안'
                  : '예시 회의'}
          </p>
          <h1>{m.title}</h1>
        </div>
        <div className="tools noprint">
          <Button
            variant="outline"
            onClick={() =>
              setDraft(
                pending ??
                  (m.points.length
                    ? savedNotes
                    : { ...savedNotes, points: keyedPoints([''], usedPoints(m)) })
              )
            }
          >
            <Pencil />
            내용 수정
          </Button>
          {m.sources.length > 0 && (
            <Button variant="outline" onClick={() => setAppend(true)}>
              <FilePlus2 />
              자료 덧붙이기
            </Button>
          )}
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
          {m.points.length > 0 && (latest ? changed : !unfinished) && (
            <Button onClick={() => setGenerate(true)}>
              {latest ? '변경사항 반영' : '프로토타입 생성'}
            </Button>
          )}
        </div>
      </header>
      {pending && (
        <div className="notice tools noprint">
          작성 중인 수정 내용이 있습니다.
          <Button variant="outline" onClick={() => edit(null)}>
            초안 삭제
          </Button>
          <Button onClick={() => setDraft(pending)}>이어서 수정</Button>
        </div>
      )}
      {menu && (
        <div className="tools end noprint">
          {(['PDF', 'Word', 'Markdown'] as const).map((f) => (
            <Button
              variant="outline"
              key={f}
              onClick={() => {
                exportNotes(m, f, partialNotice(m));
                toggle(false);
              }}
            >
              {f === 'PDF' ? 'PDF로 인쇄' : f}
            </Button>
          ))}
        </div>
      )}
      {!m.points.length && (
        <p className="notice">
          참고 링크만 등록했습니다. 링크 본문은 읽지 않았습니다. 내용 수정에서 핵심 요약과
          요구사항을 추가하면 시연을 만들 수 있습니다.
        </p>
      )}
      {changed && latest && (
        <div className="notice noprint">
          <b>기존 시연은 수정 전 내용입니다.</b>
          {latest.notes.points
            .filter((old) => !m.points.some((p) => p.id === old.id && p.text === old.text))
            .map((old) => (
              <p key={old.id}>
                이전 · <del>{old.text}</del>
              </p>
            ))}
          {m.points
            .filter(
              (p) => !latest.notes.points.some((old) => p.id === old.id && p.text === old.text)
            )
            .map((p) => (
              <p key={p.id}>현재 · {p.text}</p>
            ))}
        </div>
      )}
      {partialNotice(m) && <p className="notice printonly">{partialNotice(m)}</p>}
      <AnalysisPanel
        m={m}
        blocked={!!pending}
        preview={unfinished && !latest && m.points.length ? () => setGenerate(true) : undefined}
      />
      {!generate && <DecisionReview m={m} save={save} blocked={!!pending} />}
      <div className="reading">
        <div>
          <section>
            <h2>
              <AudioLines size={18} />
              핵심 요약
            </h2>
            <div className="lead">{m.summary || '내용 필요'}</div>
            {m.summaryProposal && (
              <details className="noprint">
                <summary>상세 분석이 쓴 요약 보기</summary>
                <p>{m.summaryProposal}</p>
                <p>직접 고친 요약을 유지하고 있습니다. 바꾸려면 내용 수정에서 고치세요.</p>
              </details>
            )}
          </section>
          {!!m.teamNotes?.length && (
            <section>
              <h2>
                <UsersRound size={18} />
                팀별 정리
              </h2>
              <TeamNotes notes={m.teamNotes} sources={m.sources} />
            </section>
          )}
          <section>
            <h2>
              <ListChecks size={18} />
              합의 추적표
            </h2>
            {!m.points.length ? (
              <p>등록된 요구사항이 없습니다.</p>
            ) : (
              <AgreementTable rows={meetingRows(m)} />
            )}
          </section>
          <section>
            <h2>
              <Users size={18} />
              팀별 업무 및 담당자
            </h2>
            <div>{m.tasks || '미정'}</div>
          </section>
          <section>
            <h2>
              <CircleHelp size={18} />
              확인할 사항
            </h2>
            <div>{m.questions || '없음'}</div>
          </section>
        </div>
        <MeetingSources sources={m.sources} ai={m.ai} />
      </div>
      {generate && (
        <GenerateDialog
          m={m}
          save={save}
          show={show}
          editing={!!pending}
          close={() => setGenerate(false)}
        />
      )}
      {append && <AppendSourceDialog m={m} save={save} close={() => setAppend(false)} />}
    </>
  );
}
