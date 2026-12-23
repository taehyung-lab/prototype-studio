import { Checkbox } from '@/shared/ui/checkbox';
import { useGeneration } from '../model/use-generation';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import { useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/shared/ui/dialog';
import { Button } from '@/shared/ui/button';
import {
  emptyDraft,
  reviewRequest,
  selectedFeedback,
  needsTarget,
  scope,
  scopeNames,
  type RequestedItem,
  type RevisionDraft,
} from '../model/revision';
import { isActive } from '../model/ai-job';
import { unresolvedPoints } from '../model/decision';
import { prefersLayout } from '../model/generation-input';
import { DecisionReview } from './DecisionReview';
import { RequestMaterials, type MaterialsHandle } from './RequestMaterials';
import { WorkProgress } from './WorkProgress';
import { pendingLinkMessages } from '../model/use-request-materials';
import { download } from './download';
import { useReadTime, type ReadTime } from '../model/use-read-time';
import { template, type Version } from '../model/meeting';
import { inDemo, openChecks } from '../model/requirements';
import type { Actions } from './detail/MeetingPage';
/** 창에서 고친 요청. 생성하지 않고 닫으면 요청란으로 돌려준다. */
type EditedRequest = Pick<RevisionDraft, 'request' | 'materials'> & { skippedChecks: string[] };
export function GenerateDialog({
  m,
  save,
  show,
  close,
  draft = emptyDraft,
  editing = false,
  readTime: given,
}: Omit<Actions, 'show'> & {
  /** 새 버전을 저장한 뒤. left는 화면에서 차이를 찾지 못한 요청이다. */
  show: (left: RequestedItem[]) => void;
  close: (edited?: EditedRequest) => void;
  draft?: Omit<RevisionDraft, 'checkIds'> & { skippedChecks?: string[] };
  /** 회의 조회에 저장하지 않은 내용 수정이 있는지. */
  editing?: boolean;
  /** 이 창을 열기 전에 자료를 읽은 시간. 수정 요청 화면이 모아 둔 것을 이어 쓴다. */
  readTime?: ReadTime;
}) {
  const own = useReadTime();
  const readTime = given ?? own;
  const { request, feedbackIds, marks } = draft;
  const [reading, setReading] = useState(false);
  const previous = m.versions.at(-1);
  const feedback = selectedFeedback(m, feedbackIds);
  const text = feedback
    .flatMap((c) => [c.text, ...c.replies])
    .concat(request)
    .join(' ');
  const [kind, choose] = useState<Version['kind']>(previous?.kind ?? template(m));
  const [live, setLive] = useState(() => {
    const hint = /즉시|실시간|선택할 때|옆|전부터/;
    if (/승인 창에서만/.test(text)) return false;
    if (hint.test(text)) return true;
    if (previous && previous.revision === m.revision) return previous.live;
    return hint.test(m.points.map((p) => p.text).join(' '));
  });
  const [example, setExample] = useState(false);
  // 고르기 전에는 첫 생성과 같은 기본 방식을 쓴다. 자동 생성이 실패한 뒤 이어 할 때도 같은 화면을 만든다.
  const [chosen, setFree] = useState<boolean>();
  const free = chosen ?? prefersLayout(m);
  const [extra, setExtra] = useState(request);
  // 수정 요청 화면에서 붙인 자료로 시작하고, 이 창에서 더 붙이거나 뺄 수 있다.
  const [materials, setMaterials] = useState(draft.materials);
  // '이거', '여기'처럼 대상이 없는 말은 화면 표시나 자료가 없을 때만 되묻는다.
  const unclear =
    !marks.length &&
    !materials.length &&
    (needsTarget(extra) ||
      (!extra.trim() && feedback.some((c) => !c.position && needsTarget(c.text))));
  // 확인표에서 빠짐·다르게 됨으로 표시한 요구사항. 의견처럼 기본 포함하고 해제할 수 있다.
  const checks = openChecks(m);
  const [checkIds, setCheckIds] = useState(() =>
    checks.map((c) => c.id).filter((id) => !draft.skippedChecks?.includes(id))
  );
  const next: RevisionDraft = { request: extra, feedbackIds, checkIds, marks, materials };
  const payload = () => reviewRequest(m, next, kind, live);
  const unresolved = unresolvedPoints(m.points).length;
  const omitted = useMemo(
    () =>
      reviewRequest(
        m,
        {
          request: '',
          feedbackIds: draft.feedbackIds,
          checkIds: [],
          marks: draft.marks,
          materials,
        },
        'check',
        false
      ).omitted,
    [m, draft.feedbackIds, draft.marks, materials]
  );
  const attached = useRef<MaterialsHandle>(null);
  const [linkNotice, noteLink] = useState('');
  const { failed, unchanged, busy, submit, job, cancel } = useGeneration(
    m,
    save,
    (left) => {
      close();
      show(left);
    },
    next,
    kind,
    live,
    readTime
  );
  const leave = () =>
    close({
      request: extra,
      materials,
      skippedChecks: checks.map((c) => c.id).filter((id) => !checkIds.includes(id)),
    });
  /** 링크 칸에 남은 주소가 있으면 읽기만 하고 멈춘다. 읽은 자료를 본 뒤 다시 누르게 한다. */
  async function start() {
    const pending = await attached.current?.readPendingLink();
    noteLink(pending ? pendingLinkMessages[pending] : '');
    if (!pending) await submit(!example, free);
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) leave();
      }}
    >
      <DialogContent className="ws dialog">
        <DialogTitle>{previous ? '수정사항 반영' : '시연 만들기'}</DialogTitle>
        <DialogDescription>
          {previous
            ? 'v' + m.versions.length + ' 유지 · 새 버전 v' + (m.versions.length + 1) + ' 생성'
            : '저장한 회의 정리로 첫 시연을 만듭니다.'}
        </DialogDescription>
        <details className="request-review">
          <summary>
            요구사항 {m.points.filter(inDemo).length}개
            {previous ? ' · 선택한 의견 ' + feedback.length + '개' : ''}
            {marks.length ? ' · 화면 표시 ' + marks.length + '곳' : ''} 확인
          </summary>
          {marks.map((k) => (
            <div key={k.label} className="source">
              <b>
                화면 표시 {k.label} · {k.target}
              </b>
              {k.note && <div>{k.note}</div>}
              {k.context?.capture && (
                <img src={k.context.capture.png} alt={'표시 ' + k.label + ' 영역'} />
              )}
            </div>
          ))}
          {feedback.map((c) => (
            <div key={c.id} className="source">
              <b>
                {scopeNames[scope(c)]} · {c.target}
              </b>
              <div>{c.text}</div>
              {c.replies.map((r, i) => (
                <p key={i}>{r}</p>
              ))}
              {c.context?.capture && <img src={c.context.capture.png} alt="의견 영역" />}
              <p>{c.context?.elements.map((e) => e.id).join(', ')}</p>
            </div>
          ))}
          <div className="max-h-36 overflow-auto">
            {m.points.some((p) => !inDemo(p)) && (
              <p>
                개발 범위 밖이거나 확인이 필요한 {m.points.filter((p) => !inDemo(p)).length}개는
                시연에서 뺍니다. 회의 조회의 내용 수정에서 확인하세요.
              </p>
            )}
            {m.points.filter(inDemo).map((p) => (
              <div className="requirement" key={p.id}>
                <strong>{p.id}</strong>
                {p.text}
              </div>
            ))}
          </div>
        </details>
        <DecisionReview m={m} save={save} blocked={editing} />
        {!example && omitted.length > 0 && (
          <div className="notice" role="status">
            <b>보내지 않거나 확인하지 못한 자료 {omitted.length}건</b>
            {omitted.map((item, i) => (
              <p key={i}>{item}</p>
            ))}
          </div>
        )}
        <fieldset disabled={busy} className="stack">
          {checks.length > 0 && !example && (
            <div className="stack">
              <b>확인표에서 반영되지 않은 요구사항</b>
              {checks.map((c) => (
                <label className="tools include" key={c.id}>
                  <Checkbox
                    aria-label={c.id + ' 수정 요청에 포함'}
                    checked={checkIds.includes(c.id)}
                    onCheckedChange={(checked) =>
                      setCheckIds((prev) =>
                        checked ? [...prev, c.id] : prev.filter((id) => id !== c.id)
                      )
                    }
                  />
                  <span className="include-text">
                    {c.id} {c.text} · {c.state}
                    {c.note && <small className="check-note">{c.note}</small>}
                  </span>
                </label>
              ))}
            </div>
          )}
          <RequestMaterials
            onReading={setReading}
            readTime={readTime}
            materials={materials}
            change={setMaterials}
            ref={attached}
          />
          <label>
            추가 요청 (선택)
            <Textarea
              value={extra}
              onChange={(e) => setExtra(e.target.value)}
              placeholder="예) 선택한 항목 수를 확인 버튼 옆에 표시해 주세요."
            />
          </label>
          {example ? (
            <div className="stack">
              <p>
                예시에서는 선택한 설정만 적용합니다. 추가 요청, 의견, 화면 표시, 자료는 기록으로
                남습니다.
              </p>
              <label>
                시연 유형
                <Select
                  value={kind}
                  onValueChange={(value) => {
                    if (value) choose(value);
                  }}
                >
                  <SelectTrigger aria-label="시연 유형">
                    <SelectValue>
                      {
                        {
                          refund: '환불 관리 예시',
                          signup: '회원 가입 예시',
                          check: '요구사항 점검표',
                        }[kind]
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="refund">환불 관리 예시</SelectItem>
                    <SelectItem value="signup">회원 가입 예시</SelectItem>
                    <SelectItem value="check">요구사항 점검표</SelectItem>
                  </SelectContent>
                </Select>
              </label>
              {kind === 'refund' && (
                <label>
                  합계 표시 시점
                  <Select
                    value={live ? 'live' : 'modal'}
                    onValueChange={(value) => setLive(value === 'live')}
                  >
                    <SelectTrigger aria-label="합계 표시 시점">
                      <SelectValue>
                        {live ? '선택 즉시 버튼 옆과 승인 창' : '승인 창에서만'}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="live">선택 즉시 버튼 옆과 승인 창</SelectItem>
                      <SelectItem value="modal">승인 창에서만</SelectItem>
                    </SelectContent>
                  </Select>
                </label>
              )}
            </div>
          ) : (
            <div>
              <label className="tools">
                <Checkbox checked={free} onCheckedChange={(v) => setFree(v === true)} />
                자유 레이아웃으로 생성
              </label>
              <p>
                {free
                  ? '표와 상세 화면, 선택에 따른 화면 전환을 지원합니다.'
                  : '입력 폼과 단계별 화면을 구성합니다.'}
              </p>
            </div>
          )}
          <details className="request-options">
            <summary>기타 옵션</summary>
            <div className="stack">
              <label className="tools">
                <Checkbox checked={example} onCheckedChange={(v) => setExample(v === true)} />
                AI 없이 예시 사용
              </label>
              <div>
                <Button
                  variant="outline"
                  disabled={unclear || unresolved > 0}
                  onClick={() =>
                    download(
                      m.title + '-request.json',
                      JSON.stringify(payload(), null, 2),
                      'application/json'
                    )
                  }
                >
                  AI 요청 다운로드
                </Button>

                <p>
                  요청 내용과 캡처를 JSON 파일로만 저장합니다. 시연을 만들거나 외부에 전송하지
                  않습니다.
                </p>
              </div>
            </div>
          </details>
        </fieldset>
        {!example && (
          <p>
            시연에 넣을 항목과 그 근거 줄, 회의 시안 이미지, 기존 시연, 선택한 의견과 화면 표시,
            붙인 자료, 선택한 확인표 항목, 추가 요청을 Codex에 보냅니다. 가상 자료를 사용하세요.
          </p>
        )}
        {unclear && (
          <p role="alert">
            어떤 부분을 바꿀까요? 추가 요청에 제목, 버튼 등 대상과 원하는 동작을 적어 주세요.
          </p>
        )}
        {busy && isActive(job) && <WorkProgress job={job} cancel={() => void cancel()} />}
        {busy && !isActive(job) && <p role="status">시연을 만들고 있습니다. 잠시 기다려 주세요.</p>}
        {failed && <p role="alert">{failed}</p>}
        {linkNotice && !busy && !failed && <p role="alert">{linkNotice}</p>}
        {unchanged && !linkNotice && (
          <div>
            <p role="alert" ref={(el) => el?.scrollIntoView({ block: 'nearest' })}>
              v{unchanged.base} 화면·동작과 같아 새 버전을 만들지 않았습니다. 요청과 선택은 그대로
              남아 있습니다. 바꿀 위치와 원하는 결과를 더 구체적으로 적어 다시 시도하세요.
            </p>
            {unchanged.explanation && (
              <details>
                <summary>AI가 쓴 설명</summary>
                <p>{unchanged.explanation}</p>
              </details>
            )}
          </div>
        )}
        <div className="tools end">
          <Button variant="outline" onClick={leave} disabled={busy}>
            취소
          </Button>
          <Button
            disabled={busy || unclear || reading || unresolved > 0}
            onClick={() => void start()}
          >
            {busy
              ? '생성 중…'
              : example
                ? '예시 시연 생성'
                : previous
                  ? 'AI로 수정사항 반영'
                  : 'AI로 시연 생성'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
