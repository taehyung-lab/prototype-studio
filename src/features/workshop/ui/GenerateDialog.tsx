import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import { useState } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/shared/ui/dialog';
import { Button } from '@/shared/ui/button';
import { template, version, type Version } from '../model/meeting';
import type { Actions } from './detail/MeetingPage';
export function GenerateDialog({
  m,
  save,
  show,
  close,
  request = '',
}: Actions & { close: () => void; request?: string }) {
  const [kind, choose] = useState<Version['kind']>(template(m));
  const [live, setLive] = useState(
    /즉시|실시간|선택할 때|옆|전부터/.test([...m.points.map((p) => p.text), request].join(' '))
  );
  const [extra, setExtra] = useState(request);
  const [failed, fail] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent className="ws dialog">
        <DialogTitle>시연 만들기</DialogTitle>
        <DialogDescription>
          저장한 요구사항으로 예시를 구성합니다. AI 연결 전이라 자유 요청은 기록만 하며, 아래
          설정으로 동작을 조정할 수 있습니다.
        </DialogDescription>
        <div className="max-h-36 overflow-auto">
          {m.points.map((p, i) => (
            <div className="requirement" key={p.id}>
              <strong>{i + 1}</strong>
              {p.text}
            </div>
          ))}
        </div>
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
                  { refund: '환불 관리 예시', signup: '회원 가입 예시', check: '요구사항 점검표' }[
                    kind
                  ]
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
        <label>
          추가 요청 (선택)
          <Textarea value={extra} onChange={(e) => setExtra(e.target.value)} />
        </label>
        {kind === 'refund' && (
          <label>
            합계 표시 시점
            <Select
              value={live ? 'live' : 'modal'}
              onValueChange={(value) => setLive(value === 'live')}
            >
              <SelectTrigger aria-label="합계 표시 시점">
                <SelectValue>{live ? '선택 즉시 버튼 옆과 승인 창' : '승인 창에서만'}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="live">선택 즉시 버튼 옆과 승인 창</SelectItem>
                <SelectItem value="modal">승인 창에서만</SelectItem>
              </SelectContent>
            </Select>
          </label>
        )}
        {failed && <p role="alert">저장에 실패했습니다. 이전 버전은 유지됩니다.</p>}
        <div className="tools end">
          <Button variant="outline" onClick={close} disabled={busy}>
            취소
          </Button>
          <Button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const v = version(m, extra, kind, live);
              if (await save({ ...m, versions: [...m.versions, v] })) {
                close();
                show();
              } else {
                fail(true);
                setBusy(false);
              }
            }}
          >
            시연 생성
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
