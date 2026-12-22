import { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Undo2, X } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/shared/ui/dialog';
import type { JobView } from '../../model/ai-job';
import type { Draft, DraftItem } from '../../model/draft-edits';
import { analysisSummary } from '../../model/generation-input';
import type { Stopped } from '../../model/use-registration';
import { WorkProgress } from '../WorkProgress';

/**
 * 회의 등록 초안 확인 창. AI가 만든 제목·방향·안건을 고치고 확인하면 저장부터 첫 시연까지의 단계를 보여 준다.
 * 멈추면 저장한 회의에서 멈춘 단계를 이어서 한다. 제목과 실행 버튼은 고정하고 가운데만 스크롤한다.
 */
export function AgendaReviewDialog({
  initial,
  edited,
  busy,
  job,
  stopped,
  confirm,
  resume,
  cancel,
  close,
  openMeeting,
  openList,
}: {
  initial: Draft;
  /** 고칠 때마다 임시 저장한다. */
  edited: (draft: Draft) => void;
  busy: boolean;
  job?: JobView;
  stopped: Stopped | null;
  /** reviewMs는 이 창을 열고 확인할 때까지 걸린 시간이다. */
  confirm: (draft: Draft, reviewMs: number) => void;
  resume: () => void;
  cancel: () => void;
  close: () => void;
  openMeeting: (id: string) => void;
  openList: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [openedAt] = useState(() => Date.now());
  function change(update: (prev: Draft) => Draft) {
    const next = update(draft);
    setDraft(next);
    edited(next);
  }
  const { title, items } = draft;
  const saved = stopped?.m;
  const kept = items.filter((i) => i.text.trim());
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy && !saved) close();
      }}
    >
      <DialogContent className="ws dialog framed" showCloseButton={!busy && !saved}>
        <div className="dialog-head">
          <DialogTitle>이렇게 정리할까요?</DialogTitle>
          <DialogDescription>
            {busy
              ? '확인한 안건 ' + kept.length + '개로 상세 분석과 첫 시연을 만들고 있습니다.'
              : saved
                ? '확인한 초안은 저장했습니다. 자료를 다시 붙이지 않고 이어 갈 수 있습니다.'
                : '고친 안건을 기준으로 상세 분석하고 첫 시연까지 만듭니다. 세부 내용은 회의 조회에서 더 고칠 수 있습니다.'}
          </DialogDescription>
        </div>
        <div className="dialog-body stack">
          {busy ? (
            <WorkProgress job={job} before="초안 저장" cancel={cancel} />
          ) : saved ? (
            <b>{analysisSummary(saved).text}</b>
          ) : (
            <DraftEditor draft={draft} change={change} />
          )}
          {stopped && <p role="alert">{stopped.message}</p>}
        </div>
        {!busy && (
          <div className="dialog-foot tools end">
            {saved ? (
              <>
                <Button variant="outline" onClick={openList}>
                  목록으로 이동
                </Button>
                <Button
                  variant={stopped.next ? 'outline' : 'default'}
                  onClick={() => openMeeting(saved.id)}
                >
                  회의 조회로 이동
                </Button>
                {stopped.next && (
                  <Button onClick={resume}>
                    {stopped.next === 'analysis'
                      ? '상세 분석 이어서 하기'
                      : '시연 만들기 다시 시도'}
                  </Button>
                )}
              </>
            ) : (
              <>
                <Button variant="outline" onClick={close}>
                  다시 입력
                </Button>
                <Button
                  disabled={!title.trim()}
                  onClick={() => confirm({ ...draft, title: title.trim() }, Date.now() - openedAt)}
                >
                  확인하고 시연 만들기
                </Button>
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function DraftEditor({
  draft,
  change,
}: {
  draft: Draft;
  change: (update: (prev: Draft) => Draft) => void;
}) {
  const { title, summary, items, removed } = draft;
  const kept = items.filter((i) => i.text.trim());
  const edit = (key: string, value: Partial<DraftItem>) =>
    change((prev) => ({
      ...prev,
      items: prev.items.map((row) => (row.key === key ? { ...row, ...value } : row)),
    }));
  const move = (from: number, to: number) =>
    change((prev) => {
      const next = [...prev.items];
      next.splice(to, 0, ...next.splice(from, 1));
      return { ...prev, items: next };
    });
  /** AI가 찾은 안건만 뺀 기록을 남긴다. 직접 추가한 빈 줄을 지운 것은 결정이 아니다. */
  const remove = (item: DraftItem) =>
    change((prev) => ({
      ...prev,
      items: prev.items.filter((row) => row.key !== item.key),
      removed: Number.isNaN(Number(item.key)) ? prev.removed : [...prev.removed, item],
    }));
  /** 원래 있던 순서로 돌려놓는다. */
  const restore = (item: DraftItem) =>
    change((prev) => {
      const at = prev.items.findIndex((row) => !(Number(row.key) < Number(item.key)));
      const next = [...prev.items];
      next.splice(at < 0 ? next.length : at, 0, { ...item, reason: undefined });
      return { ...prev, items: next, removed: prev.removed.filter((r) => r.key !== item.key) };
    });
  return (
    <>
      <label>
        회의 제목
        <Input
          value={title}
          onChange={(e) => change((prev) => ({ ...prev, title: e.target.value }))}
        />
      </label>
      <label>
        합의한 방향
        <Textarea
          value={summary}
          onChange={(e) => change((prev) => ({ ...prev, summary: e.target.value }))}
        />
      </label>
      <div className="stack">
        <b>안건 {kept.length}개</b>
        {items.map((item, i) => {
          const name = '안건 ' + (i + 1);
          return (
            <div
              className="agenda-item"
              role="group"
              aria-label={name + ' 내용과 처리'}
              key={item.key}
            >
              <strong>{i + 1}</strong>
              <Textarea
                aria-label={name}
                value={item.text}
                rows={1}
                onChange={(e) => edit(item.key, { text: e.target.value })}
              />
              <div className="tools">
                <small>{item.status}</small>
                {item.scope && (
                  <Select
                    value={item.scope}
                    onValueChange={(scope) =>
                      scope && edit(item.key, { scope: scope as typeof item.scope })
                    }
                  >
                    <SelectTrigger aria-label={name + ' 개발 처리'}>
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
                <span className="grow" />
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={name + ' 위로'}
                  disabled={i === 0}
                  onClick={() => move(i, i - 1)}
                >
                  <ArrowUp />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={name + ' 아래로'}
                  disabled={i === items.length - 1}
                  onClick={() => move(i, i + 1)}
                >
                  <ArrowDown />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={name + ' 삭제'}
                  onClick={() => remove(item)}
                >
                  <X />
                </Button>
              </div>
            </div>
          );
        })}
        {!items.length && <p>안건이 없습니다. 추가하지 않으면 상세 분석에서 찾습니다.</p>}
        <Button
          variant="outline"
          onClick={() =>
            change((prev) => ({
              ...prev,
              items: [
                ...prev.items,
                { key: 'new-' + crypto.randomUUID(), text: '', status: '합의' },
              ],
            }))
          }
        >
          <Plus />
          안건 추가
        </Button>
      </div>
      {removed.length > 0 && (
        <div className="stack">
          <b>이번 초안에서 뺀 안건 {removed.length}개</b>
          <p>상세 분석에서 다시 발견돼도 시연에 넣지 않고, 뺀 이유를 확인할 항목으로 남깁니다.</p>
          {removed.map((item) => (
            <div className="agenda-removed" key={item.key}>
              <span>{item.text || '(문구를 지운 안건)'}</span>
              <Input
                aria-label={item.text + ' 뺀 이유'}
                placeholder="뺀 이유 (선택)"
                value={item.reason ?? ''}
                onChange={(e) =>
                  change((prev) => ({
                    ...prev,
                    removed: prev.removed.map((r) =>
                      r.key === item.key ? { ...r, reason: e.target.value } : r
                    ),
                  }))
                }
              />
              <Button variant="outline" size="sm" onClick={() => restore(item)}>
                <Undo2 />
                되돌리기
              </Button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
