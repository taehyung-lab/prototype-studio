import { Checkbox } from '@/shared/ui/checkbox';
import { PresentationDialog } from './PresentationDialog';
import { VersionHistory, versionLabel } from './VersionHistory';
import { RevisionResult, type ComparedPlace } from './RevisionResult';
import { useReadTime } from '../../model/use-read-time';
import { evidenceWarning } from '../../model/generation-input';
import { pendingLinkMessages } from '../../model/use-request-materials';
import { scope, scopeNames, type RequestedItem } from '../../model/revision';
import type { Mark, Material, PinPosition, SelectionContext } from '../../model/meeting';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import { Input } from '@/shared/ui/input';
import { useState, useEffect, useMemo, useRef } from 'react';
import { Crosshair, Download, MessageSquarePlus, X } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { download } from '../download';
import { prototypeHtml } from '../../model/prototype';
import { trackingHtml } from '../../model/tracking-html';
import { Checklist } from './Checklist';
import { OperationRunner } from './OperationRunner';
import { ScreenEvidence, type ShownScreen } from './ScreenEvidence';
import { coverageRows } from '../../model/demo-coverage';
import type { OperationResult } from '../../model/work-rules';
import { inDemo, requirementLinks } from '../../model/requirements';
import { GenerateDialog } from '../GenerateDialog';
import { JobStatus } from '../JobStatus';
import { useMeetingJob } from '../../model/use-meeting-analysis';
import { RequestMaterials, type MaterialsHandle } from '../RequestMaterials';
import type { Actions } from '../detail/MeetingPage';
/** 화면 표시 이름: ①②…⑳, 그 뒤는 (21)(22)… */
const markLabel = (i: number) => (i < 20 ? String.fromCodePoint(0x2460 + i) : '(' + (i + 1) + ')');
/** 화면 표시가 아닌 요청을 다음 요청란에 옮길 때의 글. */
const requestLine = (item: RequestedItem) =>
  item.kind === 'text' ? item.text : item.target + ': ' + item.text;
export function Studio({ m, save, show }: Actions) {
  const job = useMeetingJob(m.id);
  const [reading, setReading] = useState(false);
  const readTime = useReadTime();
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
  /** 생성 창에서 포함을 해제한 확인표 항목. */
  const [skippedChecks, skipChecks] = useState<string[]>([]);
  const attached = useRef<MaterialsHandle>(null);
  const [linkProblem, warnLink] = useState('');
  /** 수정 요청 초안(글·화면 표시·자료)을 비운다. 버전을 직접 바꾸거나 새 버전을 만든 뒤에 쓴다. */
  function clearRequest() {
    ask('');
    setMarks([]);
    setMaterials([]);
    skipChecks([]);
    warnLink('');
  }
  /** 새 버전에서 달라지지 않은 요청만 다음 요청에 남긴다. 화면 표시는 그대로, 나머지는 글로 옮긴다. */
  function keepRequests(left: RequestedItem[]) {
    const ids = left.map((item) => item.id);
    setMarks((prev) =>
      prev
        .filter((k) => ids.includes('mark-' + k.label))
        .map((k, i) => ({ ...k, label: markLabel(i) }))
    );
    ask(
      left
        .filter((item) => item.kind !== 'mark')
        .map(requestLine)
        .join('\n')
    );
    if (!left.length) setMaterials([]);
    skipChecks([]);
    warnLink('');
  }
  const [shown, setShown] = useState<ShownScreen>();
  // 버전마다 한 번 조작해 본다. 확인표를 저장해 회의가 바뀌어도 같은 버전이면 결과를 그대로 쓴다.
  const run = n + ' ' + (v.createdAt ?? '');
  const [operated, setOperated] = useState<{ run: string; results: OperationResult[] }>();
  const operable = !!v.layout?.work;
  const results = operated?.run === run ? operated.results : undefined;
  const coverage = useMemo(() => coverageRows(v, m.sources, results), [v, m.sources, results]);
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
    setComparing(undefined);
    setViewing({ key, index });
    const place = links.get(key)?.[index] ?? '';
    frame.current?.contentWindow?.postMessage({ view: place }, '*');
  }
  /** 보기를 끝내고 처음 누르기 전 화면으로 돌아간다. */
  function back() {
    setViewing(undefined);
    frame.current?.contentWindow?.postMessage({ view: null }, '*');
  }
  // 수정 전후를 같은 위치에서 번갈아 보는 중인지. 버전만 옮기고 작성 중인 요청은 그대로 둔다.
  const [comparing, setComparing] = useState<ComparedPlace>();
  const pendingView = useRef<string>(undefined);
  // 새 버전을 만든 직후에는 요청란까지 내려와 있으므로 수정 결과가 보이게 올린다.
  const side = useRef<HTMLElement>(null);
  const arrived = useRef(false);
  const versionOf = (value: number) => (value === m.versions.length ? null : value);
  function compare(place: ComparedPlace, side: 'before' | 'after') {
    const version = place[side];
    const area = place[`${side}Area`] ?? '';
    setViewing(undefined);
    picking(null);
    setComparing(place);
    if (version === n) frame.current?.contentWindow?.postMessage({ view: area }, '*');
    else {
      // 다른 버전의 시연이 열린 뒤(onLoad) 그 위치를 보여 준다.
      pendingView.current = area;
      select(versionOf(version));
    }
  }
  /** 비교를 끝내고 결과를 보던 버전으로 돌아간다. */
  function endCompare() {
    if (!comparing) return;
    pendingView.current = undefined;
    if (comparing.after === n) frame.current?.contentWindow?.postMessage({ view: null }, '*');
    else select(versionOf(comparing.after));
    setComparing(undefined);
  }
  const warning = evidenceWarning(m, v);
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
      // 작성 중인 의견과 화면 표시는 최신 버전의 위치이므로 이전 버전에는 그리지 않는다.
      ...(latest && position ? [{ id: '', number: comments.length + 1, position }] : []),
      ...(latest ? marks : []).map((k, i) => ({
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
      if (e.data.screen) {
        setShown(e.data.screen);
        return;
      }
      if (e.data.escape) {
        if (comparing) endCompare();
        else if (viewing) back();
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
      // 열린 창이 있으면 Esc는 그 창만 닫는다.
      if (comparing && !document.querySelector('[role="dialog"]')) endCompare();
      else if (pick || position) focus('화면 전체');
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
              setComparing(undefined);
              pendingView.current = undefined;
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
                  {i === m.versions.length ? ' · 최신' : ''} ·{versionLabel(m, i + 1)}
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
      {!generate && (job.active || job.failed) && (
        <section className="stack analysis-panel" aria-label="AI 작업 상태">
          <JobStatus m={m} work={job} />
        </section>
      )}
      {warning && (
        <p className="notice">
          {warning}{' '}
          <Button variant="ghost" onClick={show}>
            근거 확인
          </Button>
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
          {comparing && (
            <div className="viewing-bar" role="status" aria-label="수정 전후 비교">
              <span className="grow">
                <b>v{n}</b> {comparing.label} · {n === comparing.before ? '이전' : '현재'} 화면
              </span>
              {(['before', 'after'] as const)
                .filter((side) => comparing[side] !== n)
                .map((side) => (
                  <Button
                    key={side}
                    size="sm"
                    variant="outline"
                    disabled={!comparing[`${side}Area`]}
                    onClick={() => compare(comparing, side)}
                  >
                    v{comparing[side]}에서 보기
                  </Button>
                ))}
              <Button size="sm" onClick={endCompare}>
                비교 끝내기
              </Button>
            </div>
          )}
          <div className="canvas-body">
            <iframe
              sandbox="allow-scripts"
              title="시연 화면"
              key={n}
              ref={frame}
              onLoad={() => {
                // 보는 중 표시와 돌아갈 화면은 시연 문서 안에 있다. 시연이 새로 열리면(버전 바뀜·새 버전 생성) 보기도 끝낸다.
                setViewing(undefined);
                sync();
                frame.current?.contentWindow?.postMessage({ where: true }, '*');
                if (pendingView.current !== undefined)
                  frame.current?.contentWindow?.postMessage({ view: pendingView.current }, '*');
                pendingView.current = undefined;
                if (arrived.current) side.current?.scrollIntoView({ block: 'start' });
                arrived.current = false;
              }}
              srcDoc={prototypeHtml(v, 'annotate')}
            />
            {shown && <ScreenEvidence shown={shown} rows={coverage} view={view} />}
          </div>
          {operable && !results && (
            <OperationRunner key={run} v={v} done={(done) => setOperated({ run, results: done })} />
          )}
        </div>
        <aside ref={side}>
          <VersionHistory m={m} n={n} />
          <RevisionResult
            m={m}
            n={n}
            open={compare}
            {...(latest && {
              ask: (item: RequestedItem) =>
                ask((prev) => [prev.trim(), requestLine(item)].filter(Boolean).join('\n')),
              asked: (item: RequestedItem) =>
                request.includes(requestLine(item)) ||
                marks.some((k) => k.target === item.target.slice(item.target.indexOf(' ') + 1)),
            })}
          />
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
            <Checklist
              m={m}
              v={v}
              n={n}
              coverage={coverage}
              viewing={viewing}
              view={view}
              back={back}
              save={save}
            />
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
                readTime={readTime}
                materials={materials}
                change={setMaterials}
                ref={attached}
              />
              {linkProblem && <p role="alert">{linkProblem}</p>}
              <p>선택한 의견 {selectedIds.length}개와 답글을 포함합니다.</p>
              <Button
                disabled={reading}
                onClick={async () => {
                  // 남은 주소는 읽어서 창의 자료 목록에 보여 준다. 보내는 것은 그 창에서 확인한 뒤다.
                  const pending = await attached.current?.readPendingLink();
                  if (pending === 'invalid') return warnLink(pendingLinkMessages.invalid);
                  warnLink('');
                  open(true);
                }}
              >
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
          close={(edited) => {
            open(false);
            if (!edited) return;
            ask(edited.request);
            setMaterials(edited.materials);
            skipChecks(edited.skippedChecks);
          }}
          readTime={readTime}
          draft={{ request, feedbackIds: selectedIds, marks, materials, skippedChecks }}
          show={(left) => {
            arrived.current = true;
            setComparing(undefined);
            select(null);
            focus('화면 전체');
            write('');
            keepRequests(left);
            respond('');
          }}
        />
      )}
    </>
  );
}
