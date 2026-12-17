import type { PinPosition } from '../../model/meeting';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import { Input } from '@/shared/ui/input';
import { useState, useEffect, useRef } from 'react';
import { Download, MessageSquarePlus } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { download } from '../download';
import { prototypeHtml } from '../../model/prototype';
import { GenerateDialog } from '../GenerateDialog';
import type { Actions } from '../detail/MeetingPage';
export function Studio({ m, save, show }: Actions) {
  const [selected, select] = useState<number | null>(null);
  const n = selected ?? m.versions.length;
  const v = m.versions[n - 1]!;
  const frame = useRef<HTMLIFrameElement>(null);
  const [area, target] = useState('화면 전체');
  const [pick, picking] = useState(false);
  const [draft, write] = useState('');
  const [reply, respond] = useState('');
  const [generate, open] = useState(false);
  const [request, ask] = useState('');
  const comments = m.comments.filter((c) => c.version === n);
  const latest = n === m.versions.length;
  const [position, place] = useState<PinPosition>();
  const [hidden, hidePins] = useState(false);
  const [active, selectThread] = useState('');
  const [showResolved, toggleResolved] = useState(false);
  const visible = comments.filter((c) => !c.resolved || showResolved);
  const pins = visible
    .filter((c) => c.position)
    .map((c) => ({ id: c.id, number: comments.indexOf(c) + 1, position: c.position }));
  const input = useRef<HTMLTextAreaElement>(null);
  const reveal = useRef('');
  function focus(name: string, choose = false) {
    target(name);
    picking(choose);
    if (choose) hidePins(false);
    place(undefined);
    selectThread('');
  }
  function sync() {
    const markers = position ? [...pins, { id: '', number: comments.length + 1, position }] : pins;
    frame.current?.contentWindow?.postMessage(
      {
        area,
        pick,
        pins: hidden ? [] : markers,
        next: comments.length + 1,
        active,
        reveal: reveal.current,
      },
      '*'
    );
    reveal.current = '';
  }
  useEffect(() => {
    sync();
    function receive(e: MessageEvent) {
      if (e.source !== frame.current?.contentWindow || !e.data) return;
      if (e.data.cancel) {
        focus('화면 전체');
        return;
      }
      if (pick && e.data.position) {
        picking(false);
        place(e.data.position);
        target(e.data.area);
        input.current?.focus();
      }
      if (e.data.thread) {
        const c = visible.find((row) => row.id === e.data.thread);
        if (c) {
          selectThread(c.id);
          document.getElementById('comment-' + c.id)?.scrollIntoView({ block: 'nearest' });
        }
      }
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape' && (pick || position)) focus('화면 전체');
    }
    window.addEventListener('keydown', escape);
    window.addEventListener('message', receive);
    return () => {
      window.removeEventListener('keydown', escape);
      window.removeEventListener('message', receive);
    };
  });
  return (
    <>
      <header>
        <h1>{v.notes.title}</h1>
        <div className="tools">
          <Select
            value={n}
            onValueChange={(value: number | null) => {
              select(value);
              focus('화면 전체');
              write('');
              respond('');
              toggleResolved(false);
              hidePins(false);
              ask('');
            }}
          >
            <SelectTrigger aria-label="시연 버전">
              <SelectValue>
                v{n}
                {latest ? ' · 최신' : ''}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {m.versions.map((_, i) => (
                <SelectItem key={i} value={i + 1}>
                  v{i + 1}
                  {i === m.versions.length ? ' · 최신' : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            onClick={() =>
              download(
                v.notes.title + '-v' + n + '.html',
                prototypeHtml(v),
                'text/html;charset=utf-8'
              )
            }
          >
            <Download />
            HTML 다운로드
          </Button>
          {pins.length > 0 && !pick && (
            <Button variant="outline" onClick={() => hidePins(!hidden)}>
              {hidden ? '핀 보기' : '핀 숨기기'}
            </Button>
          )}
          {latest && (
            <Button onClick={() => focus('화면 전체', !pick)}>
              <MessageSquarePlus />
              {pick ? '선택 취소' : '의견 남기기'}
            </Button>
          )}
        </div>
      </header>
      {pick && (
        <p className="notice" role="status">
          원하는 곳을 클릭하거나 드래그해 영역을 지정하세요. Esc로 취소할 수 있습니다.
        </p>
      )}
      {v.revision !== m.revision && (
        <p className="notice">
          이 시연을 만든 뒤 회의 정리가 변경되었습니다.{' '}
          <Button variant="ghost" onClick={show}>
            회의 조회
          </Button>
        </p>
      )}
      <div className="stage">
        <div className="canvas">
          <iframe
            sandbox="allow-scripts"
            title="시연 화면"
            key={n}
            ref={frame}
            onLoad={sync}
            srcDoc={prototypeHtml(v, true)}
          />
        </div>
        <aside>
          <h2>요구사항</h2>
          {v.notes.points.map((p, i) => {
            const name =
              v.kind === 'check'
                ? '요구사항 ' + (i + 1)
                : v.kind === 'signup'
                  ? /약관/.test(p.text)
                    ? '약관'
                    : '이메일'
                  : /합계|금액/.test(p.text) && v.live
                    ? '결과'
                    : /승인/.test(p.text)
                      ? '일괄 승인'
                      : '신청 1';
            return (
              <Button
                variant="ghost"
                key={p.id}
                className={'requirement ' + (name === area ? 'highlight' : '')}
                onClick={() => focus(name)}
              >
                <strong>{String(i + 1).padStart(2, '0')}</strong>
                {p.text}
              </Button>
            );
          })}
          {area !== '화면 전체' && v.revision === m.revision && (
            <Button variant="outline" onClick={show}>
              회의에서 요구사항 확인
            </Button>
          )}
          {v.request && (
            <details>
              <summary>이 버전의 요청</summary>
              <p className="original">{v.request}</p>
            </details>
          )}
          <div className="tools line">
            <h2>의견 {comments.filter((c) => !c.resolved).length}개</h2>
            {comments.some((c) => c.resolved) && (
              <Button variant="ghost" onClick={() => toggleResolved(!showResolved)}>
                {showResolved ? '해결된 의견 숨기기' : '해결된 의견 보기'}
              </Button>
            )}
          </div>
          {visible.map((c) => (
            <div
              key={c.id}
              id={'comment-' + c.id}
              className={'source thread ' + (active === c.id ? 'selected' : '')}
            >
              <Button
                variant="ghost"
                className="link"
                onClick={() => {
                  hidePins(false);
                  reveal.current = c.id;
                  selectThread(c.id);
                  target(c.target);
                  if (!hidden && active === c.id) sync();
                }}
              >
                {comments.indexOf(c) + 1} · {c.target}
              </Button>
              <div>{c.text}</div>
              {c.replies.map((r, i) => (
                <p className="reply" key={i}>
                  {r}
                </p>
              ))}
              {latest && (
                <Button
                  variant="ghost"
                  onClick={async () => {
                    if (
                      await save({
                        ...m,
                        comments: m.comments.map((row) =>
                          row === c ? { ...row, resolved: !c.resolved } : row
                        ),
                      })
                    ) {
                      respond('');
                      selectThread('');
                    }
                  }}
                >
                  {c.resolved ? '다시 열기' : '해결'}
                </Button>
              )}
              {latest &&
                !c.resolved &&
                (reply === c.id ? (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const text = String(new FormData(e.currentTarget).get('text')).trim();
                      if (
                        text &&
                        (await save({
                          ...m,
                          comments: m.comments.map((row) =>
                            row === c ? { ...row, replies: [...row.replies, text] } : row
                          ),
                        }))
                      )
                        respond('');
                    }}
                  >
                    <Input name="text" aria-label="답글 입력" required />
                    <Button type="submit">답글 등록</Button>
                  </form>
                ) : (
                  <Button variant="ghost" className="link" onClick={() => respond(c.id)}>
                    답글 달기
                  </Button>
                ))}
            </div>
          ))}
          {latest ? (
            <div className="stack">
              <label>
                의견 입력 <small>{area}</small>
                <Textarea
                  ref={input}
                  value={draft}
                  placeholder="어떤 점이 다르게 느껴지나요?"
                  onChange={(e) => write(e.target.value)}
                />
              </label>
              <Button
                disabled={!draft.trim() || pick}
                variant="outline"
                onClick={async () => {
                  if (
                    await save({
                      ...m,
                      comments: [
                        ...m.comments,
                        {
                          id: crypto.randomUUID(),
                          version: n,
                          target: area,
                          position,
                          text: draft.trim(),
                          replies: [],
                        },
                      ],
                    })
                  ) {
                    write('');
                    focus('화면 전체');
                  }
                }}
              >
                의견 등록
              </Button>
              <label>
                수정 요청
                <Textarea
                  value={request}
                  placeholder="변경할 동작을 적어주세요."
                  onChange={(e) => ask(e.target.value)}
                />
              </label>
              <Button onClick={() => open(true)}>수정사항 반영</Button>
            </div>
          ) : (
            <p>이전 버전입니다. 최신 버전에서 의견을 남길 수 있습니다.</p>
          )}
        </aside>
      </div>
      {generate && (
        <GenerateDialog
          m={m}
          save={save}
          close={() => open(false)}
          request={[
            ...comments.filter((c) => !c.resolved).flatMap((c) => [c.text, ...c.replies]),
            request,
          ]
            .filter(Boolean)
            .join('\n')}
          show={() => {
            select(null);
            focus('화면 전체');
            write('');
            ask('');
            respond('');
          }}
        />
      )}
    </>
  );
}
