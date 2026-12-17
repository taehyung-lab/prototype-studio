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
  function focus(name: string, choose = false) {
    target(name);
    picking(choose);
    frame.current?.contentWindow?.postMessage({ area: name, pick: choose }, '*');
  }
  useEffect(() => {
    function receive(e: MessageEvent) {
      if (pick && e.source === frame.current?.contentWindow && typeof e.data?.area === 'string')
        focus(e.data.area);
    }
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [pick]);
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
          시연에서 의견을 남길 항목이나 버튼을 선택하세요. 선택하는 동안 시연 동작은 멈춥니다.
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
          <h2>의견 {comments.length}개</h2>
          {comments.map((c) => (
            <div key={c.id} className="source">
              <Button variant="ghost" className="link" onClick={() => focus(c.target)}>
                {c.target}
              </Button>
              <div>{c.text}</div>
              {c.replies.map((r, i) => (
                <p className="reply" key={i}>
                  {r}
                </p>
              ))}
              {latest &&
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
                    <Button>답글 등록</Button>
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
          request={[...comments.flatMap((c) => [c.text, ...c.replies]), request]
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
