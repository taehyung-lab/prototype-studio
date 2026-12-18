import { generate } from '../model/ai';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import { useState } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/shared/ui/dialog';
import { Button } from '@/shared/ui/button';
import {
  reviewRequest,
  selectedFeedback,
  createRevision,
  needsTarget,
  scope,
  scopeNames,
} from '../model/revision';
import { download } from './download';
import { template, type Version } from '../model/meeting';
import type { Actions } from './detail/MeetingPage';
export function GenerateDialog({
  m,
  save,
  show,
  close,
  request = '',
  feedbackIds = [],
}: Actions & { close: () => void; request?: string; feedbackIds?: string[] }) {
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
  const [extra, setExtra] = useState(request);
  const unclear =
    needsTarget(extra) ||
    (!extra.trim() && feedback.some((c) => !c.position && needsTarget(c.text)));
  const payload = () => reviewRequest(m, feedbackIds, extra, kind, live);
  const [failed, fail] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(ai: boolean) {
    setBusy(true);
    fail('');
    try {
      const v = ai
        ? await generate(m, feedbackIds, extra)
        : createRevision(m, feedbackIds, extra, kind, live);
      if (await save({ ...m, versions: [...m.versions, v] })) {
        close();
        show();
      } else fail('저장에 실패했습니다. 이전 버전은 유지됩니다.');
    } catch {
      fail(
        'AI 생성에 실패했습니다. Codex 로그인과 요청 크기를 확인하고 다시 시도하세요. 이전 버전은 유지됩니다.'
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent className="ws dialog">
        <DialogTitle>
          {previous ? 'v' + m.versions.length + '에서 새 시연 만들기' : '시연 만들기'}
        </DialogTitle>
        <DialogDescription>
          AI 생성 시 저장한 회의 정리, 이전 시연, 선택한 대화와 이미지, 추가 요청을 Codex에
          전송합니다. 가상 자료를 사용하세요.
        </DialogDescription>
        <div className="max-h-36 overflow-auto">
          {m.points.map((p, i) => (
            <div className="requirement" key={p.id}>
              <strong>{i + 1}</strong>
              {p.text}
            </div>
          ))}
        </div>
        {previous && (
          <details>
            <summary>AI 요청 미리보기 · 선택한 의견 {feedback.length}개</summary>
            <p>
              회의 정리, 기존 시연 HTML, 선택한 대화와 위치, 이미지를 파일에 포함합니다. 다운로드만
              하면 외부로 전송하지 않습니다.
            </p>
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
          </details>
        )}
        <fieldset disabled={busy} className="stack">
          <label>
            추가 요청 (선택)
            <Textarea value={extra} onChange={(e) => setExtra(e.target.value)} />
          </label>
          <div className="stack">
            <b>AI 없이 예시로 만들기</b>
            <p>설정으로만 동작을 조정합니다. 추가 요청은 기록됩니다.</p>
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
            <Button disabled={busy || unclear} variant="outline" onClick={() => void submit(false)}>
              시연 생성
            </Button>
          </div>
        </fieldset>
        {unclear && (
          <p role="alert">
            어떤 부분을 바꿀까요? 추가 요청에 제목, 버튼 등 대상과 원하는 동작을 적어 주세요.
          </p>
        )}
        <Button
          variant="outline"
          disabled={unclear}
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
        {busy && <p role="status">시연을 만들고 있습니다. 잠시 기다려 주세요.</p>}
        {failed && <p role="alert">{failed}</p>}
        <div className="tools end">
          <Button variant="outline" onClick={close} disabled={busy}>
            취소
          </Button>
          <Button disabled={busy || unclear} onClick={() => void submit(true)}>
            {busy ? '생성 중…' : 'AI로 시연 생성'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
