import { Checkbox } from '@/shared/ui/checkbox';
import { PresentationDialog } from './PresentationDialog';
import { VersionHistory } from './VersionHistory';
import { scope, scopeNames } from '../../model/revision';
import type { Mark, Material, PinPosition, SelectionContext } from '../../model/meeting';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import { Input } from '@/shared/ui/input';
import { useState, useEffect, useRef } from 'react';
import { Crosshair, Download, MessageSquarePlus, X } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { download } from '../download';
import { prototypeHtml } from '../../model/prototype';
import { trackingHtml } from '../../model/tracking-html';
import { Checklist } from './Checklist';
import { inDemo, requirementLinks } from '../../model/requirements';
import { GenerateDialog } from '../GenerateDialog';
import { RequestMaterials } from '../RequestMaterials';
import type { Actions } from '../detail/MeetingPage';
/** 화면 표시 이름: ①②…⑳, 그 뒤는 (21)(22)… */
const markLabel = (i: number) => (i < 20 ? String.fromCodePoint(0x2460 + i) : '(' + (i + 1) + ')');
export function Studio({ m, save, show }: Actions) {
  const [reading, setReading] = useState(false);
  const [present, presenting] = useState(false);
  const [selected, select] = useState<number | null>(null);
  const n = selected ?? m.versions.length;
  const v = m.versions[n - 1]!;
  const [tab, setTab] = useState<'checks' | 'comments'>('checks');
  const frame = useRef<HTMLIFrameElement>(null);
  const [area, target] = useState('화면 전체');
  // 시연에서 위치를 고르는 중인지, 고른 위치가 의견(운영팀과 대화)인지 수정 요청의 화면 표시인지.
  const [pick, picking] = useState<'comment' | 'mark' | null>(null);
  const [draft, write] = useState('');
  const [reply, respond] = useState('');
  const [generate, open] = useState(false);
  const [request, ask] = useState('');
  const [marks, setMarks] = useState<Mark[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  /** 수정 요청 초안(글·화면 표시·자료)을 비운다. 버전을 바꾸거나 새 버전을 만든 뒤에 쓴다. */
  function clearRequest() {
    ask('');
    setMarks([]);
    setMaterials([]);
  }
  const comments = m.comments.filter((c) => c.version === n);
  const latest = n === m.versions.length;
  const [selection, setSelection] = useState<{
    target: string;
    position: PinPosition;
    context: SelectionContext;
  }>();
  const { target: draftTarget = '화면 전체', position, context } = selection ?? {};
  const [excluded, exclude] = useState<string[]>([]);
  const selectedIds = comments
    .filter((c) => !c.resolved && !excluded.includes(c.id))
    .map((c) => c.id);

  const [hidden, hidePins] = useState(false);
  const [active, selectThread] = useState('');
  const [showResolved, toggleResolved] = useState(false);
  const visible = comments.filter((c) => !c.resolved || showResolved);
  const pins = visible
    .filter((c) => c.position)
    .map((c) => ({ id: c.id, number: comments.indexOf(c) + 1, position: c.position }));
  const input = useRef<HTMLTextAreaElement>(null);
  // 확인표에서 누른 요구사항을 시연에서 보는 중인지. 의견을 남길 위치(area)와는 따로 둔다.
  const links = requirementLinks(v);
  const [viewing, setViewing] = useState<{ key: string; index: number }>();
  const viewed = viewing && v.notes.points.find((p) => p.id === viewing.key);
  const places = (viewing && links.get(viewing.key)) ?? [];
  function view(key: string, index: number) {
    setViewing({ key, index });
    const place = links.get(key)?.[index] ?? '';
    frame.current?.contentWindow?.postMessage({ view: place }, '*');
  }
  /** 보기를 끝내고 처음 누르기 전 화면으로 돌아간다. */
  function back() {
    setViewing(undefined);
    frame.current?.contentWindow?.postMessage({ view: null }, '*');
  }
  const reveal = useRef('');
  function focus(name: string, choose = false) {
    target(name);
    picking(choose ? 'comment' : null);
    if (choose) {
      hidePins(false);
      setTab('comments');
    }
    setSelection(undefined);
    selectThread('');
  }
  function sync() {
    const markers = [
      ...pins,
      ...(position ? [{ id: '', number: comments.length + 1, position }] : []),
      ...marks.map((k, i) => ({
        id: 'mark-' + i,
        number: k.label,
        label: '표시 ' + k.label,
        kind: 'mark',
        position: k.position,
      })),
    ];
    frame.current?.contentWindow?.postMessage(
      {
        area,
        pick: !!pick,
        pins: hidden ? [] : markers,
        next: pick === 'mark' ? markLabel(marks.length) : comments.length + 1,
        nextKind: pick === 'mark' ? 'mark' : '',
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
      if (e.data.escape) {
        if (viewing) back();
        return;
      }
      if (e.data.cancel) {
        focus('화면 전체');
        return;
      }
      if (pick === 'mark' && e.data.position) {
        picking(null);
        setMarks((prev) => [
          ...prev,
          {
            label: markLabel(prev.length),
            target: e.data.area,
            position: e.data.position,
            context: e.data.context,
            note: '',
          },
        ]);
        return;
      }
      if (pick && e.data.position) {
        picking(null);
        setSelection({ target: e.data.area, position: e.data.position, context: e.data.context });
        target(e.data.area);
        input.current?.focus();
      }
      if (e.data.thread) {
        const c = visible.find((row) => row.id === e.data.thread);
        if (c) {
          setTab('comments');
          selectThread(c.id);
          document.getElementById('comment-' + c.id)?.scrollIntoView({ block: 'nearest' });
        }
      }
    }
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      if (pick || position) focus('화면 전체');
      // 열린 창이 있으면 Esc는 그 창만 닫는다.
      else if (viewing && !document.querySelector('[role="dialog"]')) back();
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
              clearRequest();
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
                <SelectItem
                  aria-label={i === m.versions.length ? 'v' + (i + 1) + ' · 최신' : 'v' + (i + 1)}
                  key={i}
                  value={i + 1}
                >
                  v{i + 1}
                  {i === m.versions.length ? ' · 최신' : ''} ·{' '}
                  {m.versions[i]?.summary ?? (i === 0 ? '최초 생성' : '이전 시연')}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            onClick={() =>
              download(
                v.notes.title + '-v' + n + '.html',
                v.source ?? prototypeHtml(v),
                'text/html;charset=utf-8'
              )
            }
          >
            <Download />
            HTML 다운로드
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              download(
                v.notes.title + '-합의 시연본-v' + n + '.html',
                trackingHtml(m, n),
                'text/html;charset=utf-8'
              )
            }
          >
            <Download />
            합의 시연본 다운로드
          </Button>
          <Button variant="outline" onClick={() => presenting(true)}>
            시연본 관리
          </Button>
          {present && (
            <PresentationDialog
              m={m}
              save={save}
              n={n}
              close={(updated) => {
                presenting(false);
                if (updated) {
                  select(null);
                  focus('화면 전체');
                  clearRequest();
                  back();
                }
              }}
            />
          )}
          {pins.length > 0 && !pick && (
            <Button variant="outline" onClick={() => hidePins(!hidden)}>
              {hidden ? '핀 보기' : '핀 숨기기'}
            </Button>
          )}
          {latest && (
            <Button onClick={() => focus('화면 전체', pick !== 'comment')}>
              <MessageSquarePlus />
              {pick === 'comment' ? '선택 취소' : '의견 남기기'}
            </Button>
          )}
        </div>
      </header>
      {pick && (
        <p className="notice" role="status">
          {pick === 'mark' ? '수정 요청에 표시할' : '의견을 남길'} 곳을 클릭하거나 드래그해 영역을
          지정하세요. Esc로 취소할 수 있습니다.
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
          {viewing && viewed && (
            <div className="viewing-bar" role="status" aria-label="보는 중인 요구사항">
              <span className="grow">
                <b>{viewing.key}</b> {viewed.text} · 보는 중
                {places.length === 0 && ' · 연결된 화면 없음'}
                {places.length > 1 && ' · 위치 ' + (viewing.index + 1) + '/' + places.length}
              </span>
              {places.length > 1 && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => view(viewing.key, (viewing.index + 1) % places.length)}
                >
                  다음 위치
                </Button>
              )}
              <Button size="sm" onClick={back}>
                원래 화면으로
              </Button>
            </div>
          )}
          <iframe
            sandbox="allow-scripts"
            title="시연 화면"
            key={n}
            ref={frame}
            onLoad={() => {
              // 보는 중 표시와 돌아갈 화면은 시연 문서 안에 있다. 시연이 새로 열리면(버전 바뀜·새 버전 생성) 보기도 끝낸다.
              setViewing(undefined);
              sync();
            }}
            srcDoc={prototypeHtml(v, 'annotate')}
          />
        </div>
        <aside>
          <VersionHistory m={m} n={n} />
          <div role="tablist" className="side-tabs" aria-label="시연 검토">
            <Button
              role="tab"
              variant="ghost"
              aria-selected={tab === 'checks'}
              onClick={() => setTab('checks')}
            >
              확인표 {v.notes.points.filter(inDemo).length}
            </Button>
            <Button
              role="tab"
              variant="ghost"
              aria-selected={tab === 'comments'}
              onClick={() => setTab('comments')}
            >
              의견 {comments.filter((c) => !c.resolved).length}
            </Button>
          </div>
          {tab === 'checks' && (
            <Checklist m={m} v={v} n={n} viewing={viewing} view={view} back={back} save={save} />
          )}
          {tab === 'checks' && viewing && v.revision === m.revision && (
            <Button variant="outline" onClick={show}>
              회의에서 요구사항 확인
            </Button>
          )}
          {tab === 'comments' && (
            <>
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
                  <small>{scopeNames[scope(c)]}</small>
                  <div>{c.text}</div>
                  {c.context?.capture && (
                    <details>
                      <summary>선택한 화면 보기</summary>
                      <img alt="의견 작성 당시 화면" src={c.context.capture.png} />
                    </details>
                  )}
                  {latest && !c.resolved && (
                    <label className="tools include">
                      <Checkbox
                        aria-label={'의견 ' + (comments.indexOf(c) + 1) + ' 반영'}
                        checked={!excluded.includes(c.id)}
                        onCheckedChange={(checked) =>
                          exclude((prev) =>
                            checked ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                          )
                        }
                      />
                      수정 요청에 포함
                    </label>
                  )}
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
              {latest && (
                <div className="stack">
                  {position && (
                    <div>
                      {context?.capture ? (
                        <img alt="선택한 화면" src={context.capture.png} />
                      ) : (
                        <p>이미지 없이 위치 정보만 저장됩니다.</p>
                      )}
                      <p>{context?.elements.map((el) => el.label).join(' · ')}</p>
                    </div>
                  )}
                  <label>
                    의견 입력 <small>{draftTarget}</small>
                    <Textarea
                      ref={input}
                      value={draft}
                      placeholder="어떤 점이 다르게 느껴지나요?"
                      onChange={(e) => write(e.target.value)}
                    />
                  </label>
                  <Button
                    disabled={!draft.trim() || !!pick}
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
                              target: draftTarget,
                              position,
                              context,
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
                </div>
              )}
            </>
          )}
          {latest ? (
            <section className="stack request-box" aria-label="수정 요청">
              <label>
                수정 요청
                <Textarea
                  value={request}
                  placeholder="변경할 동작을 적어주세요. 글, 화면 표시, 자료 중 하나만 있어도 됩니다."
                  onChange={(e) => ask(e.target.value)}
                />
              </label>
              <div className="stack">
                <div className="tools line">
                  <b>화면 표시 {marks.length}곳</b>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      focus('화면 전체');
                      picking(pick === 'mark' ? null : 'mark');
                      hidePins(false);
                    }}
                  >
                    <Crosshair />
                    {pick === 'mark' ? '표시 취소' : '화면에 표시'}
                  </Button>
                </div>
                {marks.map((k, i) => (
                  <div className="mark" key={i}>
                    {k.context?.capture && (
                      <img alt={'표시 ' + k.label + ' 화면'} src={k.context.capture.png} />
                    )}
                    <div className="stack grow">
                      <small>
                        {k.label} · {k.target}
                      </small>
                      <Input
                        aria-label={'표시 ' + k.label + ' 메모'}
                        placeholder="이곳을 어떻게 바꿀까요? (선택)"
                        value={k.note}
                        onChange={(e) =>
                          setMarks((prev) =>
                            prev.map((row, j) => (j === i ? { ...row, note: e.target.value } : row))
                          )
                        }
                      />
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={'표시 ' + k.label + ' 삭제'}
                      onClick={() =>
                        setMarks((prev) =>
                          prev
                            .filter((_, j) => j !== i)
                            .map((row, j) => ({ ...row, label: markLabel(j) }))
                        )
                      }
                    >
                      <X />
                    </Button>
                  </div>
                ))}
              </div>
              <RequestMaterials
                onReading={setReading}
                materials={materials}
                change={setMaterials}
              />
              <p>선택한 의견 {selectedIds.length}개와 답글을 포함합니다.</p>
              <Button disabled={reading} onClick={() => open(true)}>
                수정사항 반영
              </Button>
            </section>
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
          draft={{ request, feedbackIds: selectedIds, marks, materials }}
          show={() => {
            select(null);
            focus('화면 전체');
            write('');
            clearRequest();
            respond('');
          }}
        />
      )}
    </>
  );
}
