import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Download } from 'lucide-react';
import { download } from '@/features/workshop';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { Spinner } from '@/shared/ui/spinner';
import { demoAddress, demoPermissions } from '../model/demo-address';
import { versionName } from '../model/demo';
import { useDemo } from '../model/use-demos';
import { useMaterials } from '../model/use-materials';
import { countText, minutes, workText } from '../model/work-text';
import { DemoMaterials } from './DemoMaterials';
import { OpenQuestions } from './OpenQuestions';
import './demos.css';

/** 시연을 화면 전체로 보고, 고칠 것을 말하고, 회차별로 내려받는다. 메뉴와 정리본은 시연 안에 있다. */
export function DemoPage({ id, back }: { id: string; back: () => void }) {
  const { query, change, run, file, originals } = useDemo(id);
  const [chosen, setChosen] = useState<number>();
  const [panel, setPanel] = useState<'change' | 'round' | 'check'>();
  const [text, setText] = useState('');
  /** 멈춘 요청을 고쳐 보낼 때 이어 가는 제안. */
  const [adopting, setAdopting] = useState<string>();
  const [preview, setPreview] = useState(0);
  const [screen, setScreen] = useState<string>();
  const [answer, setAnswer] = useState('');
  const materials = useMaterials((query.data?.versions.at(-1)?.round ?? 0) + 1);
  const frame = useRef<HTMLIFrameElement>(null);
  const { mutate: readOriginals } = originals;
  useEffect(() => {
    const listen = (e: MessageEvent<{ screen?: unknown; refs?: unknown } | null>) => {
      if (e.source !== frame.current?.contentWindow) return;
      if (typeof e.data?.screen === 'string') setScreen(e.data.screen);
      const refs = e.data?.refs;
      if (Array.isArray(refs) && refs.every((x) => typeof x === 'string')) readOriginals(refs);
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [readOriginals]);
  const d = query.data;
  if (!d)
    return (
      <div className="ws demo-page">
        <p role={query.error ? 'alert' : 'status'}>{query.error?.message ?? '불러오는 중'}</p>
        <Button variant="outline" onClick={back}>
          목록
        </Button>
      </div>
    );
  const latest = d.versions.at(-1);
  const version = d.versions.find((v) => v.number === chosen) ?? latest;
  const work = d.work;
  const busy = work?.state === 'running';
  const old = version !== latest;
  const failure = change.error ?? run.error ?? file.error ?? originals.error;
  const checks = d.proposals.length + d.problems.length + (d.questions.length || d.unknown.length);
  const toggle = (name: typeof panel) => setPanel((now) => (now === name ? undefined : name));
  const send = (request: string, more = false, adopt?: string) =>
    change.mutate(
      {
        text: request,
        base: latest!.number,
        ...(screen && { screen }),
        ...(adopt && { adopt }),
        ...(more && { collect: materials.collect }),
      },
      {
        onSuccess: () => {
          setPanel(undefined);
          setText('');
          setAdopting(undefined);
          setChosen(undefined);
          materials.clear();
        },
      }
    );
  // 정리가 끝나면 시연을 기다리지 않고 정리본부터 연다. 그 뒤에 만든 화면은 원할 때 다시 연다.
  const seen = preview || +!!work?.ready;
  const address = version
    ? demoAddress(id, version.number)
    : seen
      ? demoAddress(id, undefined) + '&done=' + seen
      : undefined;
  return (
    <div className="ws demo-page">
      <div className="demo-bar">
        <Button variant="ghost" size="sm" onClick={back}>
          <ArrowLeft size={16} /> 목록
        </Button>
        <b>{d.title}</b>
        {d.versions.map((v) => (
          <Button
            key={v.number}
            size="sm"
            variant={v === version ? 'default' : 'outline'}
            aria-pressed={v === version}
            title={v.request || v.summary}
            onClick={() => setChosen(v.number)}
          >
            {versionName(v)}
          </Button>
        ))}
        {version && <span className="demo-count">{countText(version.counts)}</span>}
        <span className="grow" />
        {latest && (
          <>
            <Button
              size="sm"
              variant="outline"
              aria-expanded={panel === 'check'}
              onClick={() => toggle('check')}
            >
              확인할 것 {checks}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || old}
              aria-expanded={panel === 'round'}
              onClick={() => toggle('round')}
            >
              다음 회차 자료
            </Button>
            <Button
              size="sm"
              disabled={busy || old}
              aria-expanded={panel === 'change'}
              onClick={() => toggle('change')}
            >
              수정 요청
            </Button>
          </>
        )}
        {version && (
          <Button
            size="sm"
            variant="outline"
            disabled={file.isPending}
            onClick={() =>
              file.mutate(version.number, {
                onSuccess: (html) =>
                  download(
                    `${d.title} ${versionName(version)}.html`,
                    html,
                    'text/html;charset=utf-8'
                  ),
              })
            }
          >
            <Download size={15} /> 내려받기
          </Button>
        )}
      </div>
      {work && work.state !== 'done' && (
        <div className="demo-work" role={busy ? 'status' : 'alert'}>
          {busy && <Spinner />}
          <span>
            {work.kind === 'make' ? '시연 만들기' : '시연 고치기'} · {workText(work)}
          </span>
          {busy ? (
            <Button size="sm" variant="outline" onClick={() => run.mutate('cancel')}>
              취소
            </Button>
          ) : (
            <>
              {work.question ? (
                <form
                  className="tools"
                  onSubmit={(e) => {
                    e.preventDefault();
                    run.mutate({ answer }, { onSuccess: () => setAnswer('') });
                  }}
                >
                  <Input
                    aria-label="물음에 답하기"
                    value={answer}
                    maxLength={1000}
                    onChange={(e) => setAnswer(e.target.value)}
                  />
                  <Button size="sm" type="submit" disabled={!answer.trim() || run.isPending}>
                    답하고 이어서 하기
                  </Button>
                </form>
              ) : (
                <Button size="sm" onClick={() => run.mutate('retry')}>
                  이어서 하기
                </Button>
              )}
              {work.change?.text && !work.change.materials?.length && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setText(work.change!.text);
                    setAdopting(work.change!.adopt);
                    setPanel('change');
                  }}
                >
                  요청 고쳐 다시 보내기
                </Button>
              )}
            </>
          )}
          {!latest && work.ready !== undefined && work.ready > seen && (
            <Button size="sm" variant="outline" onClick={() => setPreview(work.ready!)}>
              지금까지 만든 화면 보기
            </Button>
          )}
        </div>
      )}
      {failure && (
        <p role="alert" className="demo-work">
          {failure.message}
        </p>
      )}
      {originals.data && (
        <section className="demo-panel" aria-label="원문">
          <Button size="sm" variant="outline" onClick={() => originals.reset()}>
            원문 닫기
          </Button>
          {originals.data.map((x) => (
            <div key={x.ref}>
              <b>
                {x.ref} · {x.from}
              </b>
              <p className="demo-original">{x.text}</p>
            </div>
          ))}
        </section>
      )}
      {panel === 'change' && latest && (
        <form
          className="demo-panel"
          onSubmit={(e) => {
            e.preventDefault();
            send(text, false, adopting);
          }}
        >
          <label>
            고칠 내용 <small>지금 보고 있는 화면을 함께 보냅니다</small>
            <Textarea value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} />
          </label>
          <Button type="submit" disabled={!text.trim() || change.isPending}>
            시연에 반영
          </Button>
        </form>
      )}
      {panel === 'round' && latest && (
        <form
          className="demo-panel"
          onSubmit={(e) => {
            e.preventDefault();
            send(text, true);
          }}
        >
          <p>
            {latest.round + 1}차 시연을 만듭니다. 이미 합의한 내용과 다르면 바꾸지 않고 ‘확인할
            것’에 보입니다.
          </p>
          <DemoMaterials materials={materials} />
          <Button
            type="submit"
            disabled={
              materials.empty || !!materials.unread || !!materials.reading || change.isPending
            }
          >
            {latest.round + 1}차 시연 만들기
          </Button>
        </form>
      )}
      {panel === 'check' && (
        <div className="demo-panel">
          {!checks && !d.unsure.length && <p>확인할 것이 없습니다.</p>}
          {d.proposals.map((p) => (
            <div key={p.id} className="demo-check">
              <b>기존 합의와 다른 {p.round}차 자료</b>
              <p>기존: {p.text}</p>
              <p>새 자료: {p.proposal}</p>
              <div className="tools">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => run.mutate({ keep: p.id })}
                >
                  기존 유지
                </Button>
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    send(
                      `정리글 ${p.note}을(를) 새 자료의 내용으로 바꿔 주세요: ${p.proposal}`,
                      false,
                      p.id
                    )
                  }
                >
                  새 내용으로 바꾸기
                </Button>
              </div>
            </div>
          ))}
          {d.problems.map((p) => (
            <p key={p}>
              <b>시안과 다르거나 고치지 못한 곳</b> {p}
            </p>
          ))}
          {d.unsure.length > 0 && (
            <details>
              <summary>앱이 확인하지 못한 것 {d.unsure.length}개</summary>
              {d.unsure.map((x) => (
                <p key={x}>{x}</p>
              ))}
            </details>
          )}
          {d.unknown.length > 0 && (
            <details>
              <summary>
                정해야 할 것 {d.questions.length || d.unknown.length}가지
                {d.questions.length > 0 && ` (물음 ${d.unknown.length}개)`}
              </summary>
              {d.questions.length ? (
                <OpenQuestions
                  key={latest?.number}
                  questions={d.questions}
                  disabled={busy || old || change.isPending}
                  send={(request) => send(request)}
                />
              ) : (
                d.unknown.map((x) => <p key={x}>{x}</p>)
              )}
            </details>
          )}
          {d.still.length > 0 && (
            <details>
              <summary>시연에서 아직 움직이지 않는 규칙 {d.still.length}개</summary>
              {d.still.map((x) => (
                <p key={x}>{x}</p>
              ))}
            </details>
          )}
          <details>
            <summary>버전별 바뀐 내용</summary>
            {d.versions.map((v) => (
              <div key={v.number}>
                <b>{versionName(v)}</b> {v.request || v.summary}
                <ul>
                  {v.changed.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </div>
            ))}
          </details>
          <details>
            <summary>등록한 자료 {d.materials.length}개</summary>
            {d.materials.map((m, i) => (
              <p key={i}>
                {m.name} {m.gaps.join(' · ')}
              </p>
            ))}
            {work?.ms && <p>마지막 작업에 {minutes(work.ms)} 걸렸습니다.</p>}
          </details>
        </div>
      )}
      {address ? (
        <iframe
          key={address}
          ref={frame}
          title={d.title + ' 시연'}
          src={address}
          sandbox={demoPermissions}
        />
      ) : (
        <p className="demo-empty">
          자료 정리가 끝나면 여기서 정리본을 먼저 볼 수 있습니다. 창을 닫아도 계속 만듭니다.
        </p>
      )}
    </div>
  );
}
