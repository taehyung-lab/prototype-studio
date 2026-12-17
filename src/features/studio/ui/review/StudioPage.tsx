import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Textarea } from '@/shared/ui/textarea';
import { Layers, MessageCircle, ArrowUp, WandSparkles, Monitor } from 'lucide-react';
import { useState } from 'react';

const refunds = [
  { id: 1042, amount: 30000, reason: '주문 취소' },
  { id: 1041, amount: 50000, reason: '중복 결제' },
  { id: 1040, amount: 12000, reason: '주문 취소' },
];
const roles = ['운영팀', '개발자', '관리자'] as const;
type Role = (typeof roles)[number];
const won = (amount: number) => amount.toLocaleString('ko-KR') + '원';

function RefundPreview({ preview }: { preview: boolean }) {
  const [selected, setSelected] = useState([1042, 1041]);
  const total = refunds.reduce(
    (sum, row) => (selected.includes(row.id) ? sum + row.amount : sum),
    0
  );
  const [confirming, setConfirming] = useState(false);
  return (
    <section
      aria-label="환불 시연"
      className="overflow-hidden rounded-2xl border bg-white shadow-sm"
    >
      <div className="flex items-center gap-2 border-b px-5 py-4 text-sm text-slate-600">
        <Monitor />
        시연 화면{' '}
        <strong className="ml-auto text-indigo-700">{preview ? 'v2 미리보기' : 'v1'}</strong>
      </div>
      <div className="bg-[radial-gradient(#dbe0e8_1px,transparent_1px)] bg-size-[16px_16px] p-3 sm:p-10">
        <div className="rounded-xl border bg-white p-4 shadow-md sm:p-7">
          <h2 className="mb-6 text-xl font-bold">환불 요청</h2>
          {refunds.map((row) => (
            <label
              key={row.id}
              className="flex cursor-pointer flex-wrap items-center gap-3 border-t py-5 text-sm"
            >
              <Checkbox
                aria-label={'신청 ' + row.id}
                checked={selected.includes(row.id)}
                onCheckedChange={(checked) =>
                  setSelected(
                    checked ? [...selected, row.id] : selected.filter((id) => id !== row.id)
                  )
                }
              />
              <span>#{row.id}</span>
              <span className="text-slate-500">{row.reason}</span>
              <b className="ml-auto">{won(row.amount)}</b>
            </label>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-6">
            <output className="text-sm">
              {selected.length}건 선택{' '}
              {preview && <b className="ml-2 text-indigo-700">{won(total)}</b>}
            </output>
            <Button
              className="relative"
              disabled={!selected.length}
              onClick={() => setConfirming(true)}
            >
              일괄 승인
              <span className="absolute -top-3 -right-2 flex size-5 items-center justify-center rounded-full bg-indigo-600 text-xs ring-2 ring-white">
                1
              </span>
            </Button>
          </div>
          {confirming && (
            <div className="mt-4 rounded-lg bg-slate-50 p-3 text-sm">
              승인 전 확인 · {won(total)}{' '}
              <Button variant="outline" onClick={() => setConfirming(false)}>
                닫기
              </Button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export function StudioPage() {
  const [role, setRole] = useState<Role>('운영팀');
  const [preview, setPreview] = useState(false);
  const [draft, setDraft] = useState('');
  const [messages, setMessages] = useState([
    { author: '운영팀', body: '승인 창을 열기 전에 선택한 금액의 합계를 버튼 옆에서 보고 싶어요.' },
  ]);
  const canPreview = role !== '운영팀';
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-5 py-4">
          <strong className="flex items-center gap-2 text-lg tracking-tight">
            <Layers className="text-indigo-600" />
            Prototype Studio
          </strong>
          <div className="flex items-center gap-1">
            <span className="mr-2 text-xs text-slate-500">시연 역할</span>
            {roles.map((item) => (
              <Button
                key={item}
                size="sm"
                variant={role === item ? 'default' : 'ghost'}
                aria-pressed={role === item}
                onClick={() => {
                  setRole(item);
                  setPreview(false);
                  setDraft('');
                }}
              >
                {item}
              </Button>
            ))}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-5 py-10">
        <h1 className="text-3xl font-bold tracking-tight">환불 관리 개선</h1>
        <p className="mt-2 mb-7 text-sm text-slate-600">
          가상 데이터로 역할별 화면을 확인합니다. 답글과 시안은 새로고침하면 초기화됩니다.
        </p>
        <div className="grid items-start gap-6 lg:grid-cols-[1fr_360px]">
          <RefundPreview preview={canPreview && preview} />
          <aside className="rounded-2xl border bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 font-bold">
              <MessageCircle size={18} className="text-indigo-600" />1 · 일괄 승인
            </h2>
            {messages.map((message, index) => (
              <div key={index} className="my-5 text-sm">
                <b>{message.author}</b>
                <p className="mt-1 leading-relaxed wrap-anywhere text-slate-600">{message.body}</p>
              </div>
            ))}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (!draft.trim()) return;
                setMessages([...messages, { author: role, body: draft.trim() }]);
                setDraft('');
              }}
            >
              <Textarea
                aria-label="답글 입력"
                placeholder="답글을 남겨 주세요"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
              <Button type="submit" className="mt-2 ml-auto flex" disabled={!draft.trim()}>
                <ArrowUp />
                답글 등록
              </Button>
            </form>
            {canPreview && (
              <div className="mt-5 border-t pt-5">
                <p className="mb-3 text-sm text-slate-600">
                  선택 금액을 표시하는 예시 시안을 비교합니다. AI 실행과 팀 공개는 연결 전입니다.
                </p>
                <Button
                  className="w-full bg-indigo-600 hover:bg-indigo-700"
                  onClick={() => setPreview(!preview)}
                >
                  <WandSparkles />
                  {preview ? '원본 보기' : '수정사항 반영'}
                </Button>
              </div>
            )}
          </aside>
        </div>
      </main>
    </div>
  );
}
