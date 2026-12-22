import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/shared/ui/dialog';
import type { Agenda } from '../../model/ai-schema';
import type { Progress } from '../../model/use-registration';

const steps = { saving: '회의 저장', detail: '자세히 정리', demo: '시연 만들기' };

/**
 * 회의 등록 초안 확인 창. AI가 만든 제목·방향·안건을 고치고 확인하면
 * 회의 저장 → 자세히 정리 → 시연 만들기를 차례로 보여 준다.
 */
export function AgendaReviewDialog({
  agenda,
  progress,
  confirm,
  close,
  openMeeting,
}: {
  agenda: Agenda;
  progress: Progress;
  confirm: (agenda: Agenda) => void;
  close: () => void;
  openMeeting: (id: string) => void;
}) {
  const [title, setTitle] = useState(agenda.title);
  const [summary, setSummary] = useState(agenda.summary);
  const [items, setItems] = useState(agenda.items);
  const running =
    progress.step === 'saving' || progress.step === 'detail' || progress.step === 'demo';
  const failed = progress.step === 'failed' ? progress : null;
  const kept = items.filter((i) => i.text.trim());
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !running && !failed?.id) close();
      }}
    >
      <DialogContent className="ws dialog">
        <DialogTitle>이렇게 정리할까요?</DialogTitle>
        <DialogDescription>
          고친 안건을 기준으로 자세히 정리하고 첫 시연까지 만듭니다. 세부 내용은 회의 조회에서 더
          고칠 수 있습니다.
        </DialogDescription>
        <fieldset className="stack" disabled={running || !!failed?.id}>
          <label>
            회의 제목
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>
            합의한 방향
            <Textarea value={summary} onChange={(e) => setSummary(e.target.value)} />
          </label>
          <div className="stack">
            <b>안건 {kept.length}개</b>
            {items.map((item, i) => (
              <div className="tools line" key={i}>
                <Input
                  aria-label={'안건 ' + (i + 1)}
                  value={item.text}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((row, j) => (j === i ? { ...row, text: e.target.value } : row))
                    )
                  }
                />
                <small>{item.status}</small>
                {item.scope && (
                  <Select
                    value={item.scope}
                    onValueChange={(scope) =>
                      scope &&
                      setItems((prev) =>
                        prev.map((x, j) =>
                          i === j ? { ...x, scope: scope as typeof item.scope } : x
                        )
                      )
                    }
                  >
                    <SelectTrigger aria-label={'안건 ' + (i + 1) + ' 개발 처리'}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {['반영', '제외', '보류', '결정 필요'].map((scope) => (
                        <SelectItem key={scope} value={scope}>
                          {scope}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={'안건 ' + (i + 1) + ' 삭제'}
                  onClick={() => setItems((prev) => prev.filter((_, j) => j !== i))}
                >
                  <X />
                </Button>
              </div>
            ))}
            {!items.length && (
              <p>AI가 안건을 찾지 못했습니다. 추가하지 않으면 자세히 정리할 때 찾습니다.</p>
            )}
            <Button
              variant="outline"
              onClick={() => setItems((prev) => [...prev, { text: '', status: '합의' }])}
            >
              <Plus />
              안건 추가
            </Button>
          </div>
        </fieldset>
        {running && (
          <ol className="steps" role="status" aria-label="진행 단계">
            {(['saving', 'detail', 'demo'] as const).map((step) => (
              <li key={step} aria-current={progress.step === step ? 'step' : undefined}>
                {steps[step]}
                {progress.step === step ? ' 중…' : ''}
              </li>
            ))}
          </ol>
        )}
        {failed && <p role="alert">{failed.message}</p>}
        <div className="tools end">
          {failed?.id ? (
            <Button onClick={() => openMeeting(failed.id!)}>회의 조회로 이동</Button>
          ) : (
            <>
              <Button variant="outline" onClick={close} disabled={running}>
                다시 입력
              </Button>
              <Button
                disabled={running || !title.trim()}
                onClick={() => confirm({ title: title.trim(), summary, items: kept })}
              >
                확인하고 시연 만들기
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
