import { useEffect, useMemo, useState, useRef } from 'react';
import { z } from 'zod';
import { useSelector } from '@tanstack/react-form';
import { useSaveForm, FormRejection } from '@boosterlab/web-kit/form';
import type { Agenda } from './ai-schema';
import {
  canRetry,
  isActive,
  recordOf,
  type EarlierStep,
  type JobStep,
  type JobView,
} from './ai-job';
import { applyDraft, draftItems, type Draft } from './draft-edits';
import {
  guessKind,
  makeMeeting,
  sourceKinds,
  type Material,
  type Meeting,
  type Source,
} from './meeting';
import { parseTeams } from './organize-minutes';
import { contentKey } from './source-identity';
import { failureOf, useAiJob } from './use-ai-job';
import { pendingLinkMessages, type PendingLink } from './use-request-materials';
import { useReadTime } from './use-read-time';
import { useStoreMeeting, meetings } from './use-workshop';
import { stepsOfDraft } from './work-times';

/**
 * 회의 등록: 글 한 칸과 자료(파일·이미지·링크) 중 무엇이든 넣는다.
 * 기본은 'AI로 정리하기' → 빠른 초안(제목·방향·안건)을 '이렇게 정리할까요?' 창에서 고치고 확인 →
 * 회의 저장 → 확인한 안건을 기준으로 상세 분석 → 첫 시연 생성 → 시연 화면. AI 작업은 서버가 하므로 새로고침해도
 * 만들던 초안과 고치던 안건을 다시 보여 주고, 확인한 뒤에는 회의 화면에서 이어진다. 실패하면 멈춘 단계부터 잇는다.
 * 'AI 없이 등록'은 원문을 줄 단위로 정리해 바로 저장한다. 입력은 확인 전까지 임시 저장한다.
 */
const schema = z.object({
  title: z.string().max(160),
  date: z.iso.date('날짜를 YYYY-MM-DD로 입력하세요.'),
  notes: z.string().max(100000),
  notesKind: z.enum(sourceKinds),
  teams: z.string().max(2000),
});
export type Fields = z.infer<typeof schema>;
const key = 'studio:registration';
/**
 * id는 저장할 회의 번호다. 저장 응답이 끊겨 다시 시도하거나 새로고침해도 같은 회의에 저장하도록 입력과 함께 보관한다.
 * asked는 초안을 맡긴 입력의 지문, edits는 그 초안에서 고친 내용이다.
 */
type Kept = { asked?: string; edits?: Draft };
/** readMs는 아직 AI 작업에 넘기지 않은 자료 읽기 시간이다. */
type Typed = { id: string; values: Fields; materials: Material[]; readMs?: number };
function draft(): Kept & Typed {
  const id = crypto.randomUUID();
  const empty: Fields = {
    title: '',
    notes: '',
    date: new Date().toLocaleDateString('sv-SE'),
    notesKind: '회의록',
    teams: '',
  };
  const raw = localStorage.getItem(key);
  if (!raw) return { id, values: empty, materials: [] };
  const saved = JSON.parse(raw) as Kept & {
    id?: string;
    values: Partial<Fields>;
    materials?: Material[];
    readMs?: number;
    files?: Source[];
  };
  // 자료를 '파일' 목록으로 저장하던 이전 임시 저장본도 이어 쓴다.
  const files = (saved.files ?? []).map(
    (f): Material => ({ name: f.name, kind: 'document', body: f.body, sourceKind: f.kind })
  );
  return {
    id: saved.id ?? id,
    values: { ...empty, ...saved.values },
    materials: saved.materials ?? files,
    readMs: saved.readMs,
    asked: saved.asked,
    edits: saved.edits,
  };
}
/** 붙인 자료를 회의 자료(sources)로 바꾼다. 노션은 본문, 피그마는 화면 이미지, 그 밖의 링크는 주소만 남는다. */
export function materialSources(materials: Material[]): Source[] {
  return materials.map((m) => {
    const scope = {
      ...(m.sheets && { sheets: m.sheets }),
      ...(m.lookup && { lookup: m.lookup }),
      ...(m.gaps && { gaps: m.gaps }),
    };
    const origin = {
      link: m.link,
      ...(m.file && { file: m.file }),
      ...(m.contentKey && { contentKey: m.contentKey }),
      ...scope,
    };
    if (m.kind === 'image') return { name: m.name, body: '', image: m.image, ...origin };
    if (m.kind === 'link') return { name: new URL(m.link!).hostname, body: '', ...origin };
    if (m.link)
      return {
        ...origin,
        name: m.name + (m.edited ? ' · 편집본' : ''),
        body: m.body ?? '',
        kind: m.sourceKind ?? '기타',
      };
    return {
      name: m.name,
      body: m.body ?? '',
      kind: m.sourceKind ?? guessKind(m.name),
      ...scope,
    };
  });
}
/** 입력한 글과 붙인 자료를 합친 회의 자료. 전송 범위 표시와 실제 전송이 같은 값을 쓴다. */
export function registrationSources(
  { notes, notesKind }: Pick<Fields, 'notes' | 'notesKind'>,
  materials: Material[]
): Source[] {
  return [
    ...(notes.trim() ? [{ name: '회의 내용', body: notes, kind: notesKind }] : []),
    ...materialSources(materials),
  ];
}
const sameSources = (a: Source[], b: Source[]) =>
  a.length === b.length &&
  a.every((s, i) => s.name === b[i]!.name && s.body === b[i]!.body && s.link === b[i]!.link);
function collect(data: Fields, materials: Material[]) {
  const sources = registrationSources(data, materials);
  if (!sources.length)
    throw new FormRejection([], '회의 내용, 파일 또는 링크 중 하나를 넣어 주세요.');
  return sources.map((s) => ({ ...s, round: 1 }));
}
/** 초안을 저장한 뒤 멈춘 상태. m은 마지막으로 저장한 회의이고, next는 이어서 할 단계다. */
export type Stopped = { message: string; m?: Meeting; next?: JobStep };
/** draft는 창을 열 때의 안건이다. 새로고침 전에 고치던 것이 있으면 그것부터 보여 준다. */
type Review = { data: Fields; sources: Source[]; agenda: Agenda; draft: Draft };
const fingerprint = (data: Fields, sources: Source[]) =>
  contentKey(JSON.stringify([data.title, data.date, data.teams, sources]));
const initialSources = ({ values, materials }: { values: Fields; materials: Material[] }) =>
  registrationSources(values, materials).map((s) => ({ ...s, round: 1 }));
function reviewOf(job: JobView, data: Fields, sources: Source[], edits?: Draft): Review {
  if (job.outcome?.type !== 'draft') throw Error(failureOf(job) || '초안 만들기를 취소했습니다.');
  const { agenda } = job.outcome;
  return { data, sources, agenda, draft: edits ?? draftItems(agenda) };
}
/** 저장 공간이 모자라면 false. */
function writeDraft(value: Kept & Typed) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
const reason = (e: unknown) => (e instanceof Error ? e.message : '다시 시도하세요.');

export function useRegistration({
  created,
  demo,
  readPendingLink,
}: {
  created: (id: string) => Promise<void>;
  demo: (id: string) => Promise<void>;
  /** 링크 칸에 추가하지 않은 주소가 남아 있으면 읽는다. */
  readPendingLink: () => Promise<PendingLink>;
}) {
  const storeMeeting = useStoreMeeting();
  const saved = useRef(false);
  const [initial] = useState(draft);
  const [materials, setMaterials] = useState(initial.materials);
  const readTime = useReadTime(initial.readMs);
  const { readMs } = readTime;
  const [warning, warn] = useState('');
  const [review, setReview] = useState<Review | null>(null);
  const [stopped, setStopped] = useState<Stopped | null>(null);
  /** 초안을 저장했거나 저장하는 중인 회의의 번호. 확인하기 전에는 빈 문자열이다. */
  const [meetingId, setMeetingId] = useState('');
  const [busy, setBusy] = useState(false);
  const sketch = useAiJob('draft:' + initial.id);
  const meetingJob = useAiJob(meetingId);
  const kept = useRef<Kept>({ asked: initial.asked, edits: initial.edits });
  const [picking, setPicking] = useState(
    () => initial.asked === fingerprint(initial.values, initialSources(initial))
  );
  const [source] = useState(() => ({ id: 'new', values: initial.values }));
  function finish() {
    saved.current = true;
    localStorage.removeItem(key);
    // 확인했거나 쓰지 않게 된 초안을 서버에 남기지 않는다. 못 지워도 보관 기간이 지나면 사라진다.
    sketch.cancel().catch(() => {});
  }
  /** 남아 있던 주소는 읽기만 하고 멈춘다. 무엇을 읽었고 무엇을 보낼지 사용자가 본 뒤 다시 누른다. */
  async function confirmPendingLink() {
    const pending = await readPendingLink();
    if (pending) throw new FormRejection([], pendingLinkMessages[pending]);
  }
  /**
   * 새 회의를 저장한다. 앞선 저장이 응답만 끊긴 경우 새로 만들지 않고 그 회의를 고친다.
   * 임시 저장을 이어받은 다른 탭도 같은 번호를 쓰므로, 자료가 다르면 다른 회의로 보고 새 번호를 준다.
   */
  async function storeNew(meeting: Meeting) {
    const existing = (await meetings()).find((row) => row.id === initial.id);
    if (!existing) return storeMeeting({ ...meeting, id: initial.id });
    if (!sameSources(existing.sources, meeting.sources)) return storeMeeting(meeting);
    // 저장 번호가 1보다 크면 이미 분석하거나 고친 회의이므로 덮어쓰지 않는다.
    if (existing.stamp > 1)
      throw Error('같은 자료로 이미 저장한 회의가 있습니다. 회의 목록에서 열어 주세요.');
    return storeMeeting({ ...meeting, id: initial.id, stamp: existing.stamp });
  }
  const editor = useSaveForm({
    source,
    schema,
    // 'AI로 정리하기': 저장하지 않고 초안만 만든다. 확인 창에서 고친 뒤 confirm이 저장한다.
    save: async (data: Fields): Promise<Review | undefined> => {
      await confirmPendingLink();
      const sources = collect(data, materials);
      keep({ asked: fingerprint(data, sources) });
      setPicking(false);
      const { title } = data;
      try {
        const job = await readTime.send((earlier) =>
          sketch.run({ kind: 'draft', title, teams: parseTeams(data.teams), sources, earlier })
        );
        return job && reviewOf(job, data, sources);
      } catch (e) {
        keep({});
        throw new FormRejection(
          [],
          'AI 초안을 만들지 못했습니다. ' + reason(e) + ' AI 없이 등록할 수도 있습니다.'
        );
      }
    },
    onSaved: (result: Review | undefined) => {
      if (result) setReview(result);
    },
    secondary: {
      schema,
      save: async (data: Fields) => {
        await confirmPendingLink();
        const meeting = {
          ...makeMeeting(data.title, data.date, collect(data, materials)),
          teams: parseTeams(data.teams),
        };
        try {
          return await storeNew(meeting);
        } catch (e) {
          throw new FormRejection([], e instanceof Error ? e.message : '저장하지 못했습니다.');
        }
      },
      onSaved: async (m: Meeting) => {
        finish();
        await created(m.id);
      },
    },
  });
  const store = editor.form.store;
  const notes = useSelector(store, (s) => s.values.notes);
  const notesKind = useSelector(store, (s) => s.values.notesKind);
  const sources = useMemo(
    () => registrationSources({ notes, notesKind }, materials),
    [notes, notesKind, materials]
  );
  useEffect(() => {
    function saveDraft() {
      if (saved.current) return;
      const values = store.state.values;
      if (!writeDraft({ id: initial.id, values, materials, readMs, ...kept.current }))
        warn('임시 저장에 실패했습니다. 이미지 자료가 크면 다시 붙여야 할 수 있습니다.');
    }
    saveDraft();
    const subscription = store.subscribe(saveDraft);
    return () => subscription.unsubscribe();
  }, [store, materials, readMs, initial.id]);
  function keep(next: Kept) {
    kept.current = next;
    if (!saved.current)
      writeDraft({ id: initial.id, values: store.state.values, materials, readMs, ...next });
  }
  // 새로고침하거나 창을 닫기 전에 맡긴 초안이 끝났으면 이어 받는다. 입력이 그때와 다르면 쓰지 않는다.
  if (picking && sketch.job && !isActive(sketch.job)) {
    setPicking(false);
    if (sketch.job.outcome?.type === 'draft')
      setReview(reviewOf(sketch.job, initial.values, initialSources(initial), initial.edits));
    else warn('만들던 초안이 멈췄습니다. ' + failureOf(sketch.job) + ' 다시 정리해 주세요.');
  }

  /** 확인한 초안을 저장하고 상세 분석과 첫 시연을 서버에 맡긴다. */
  async function confirm(draft: Draft, reviewMs: number) {
    if (!review || busy) return;
    const { data, sources, agenda } = review;
    const earlier: EarlierStep[] = [
      ...stepsOfDraft(sketch.job?.log ?? []),
      { step: 'review', ms: reviewMs },
    ];
    setStopped(null);
    setBusy(true);
    let m: Meeting;
    try {
      const base = makeMeeting(draft.title, data.date, sources);
      m = await storeNew({
        ...applyDraft(base, agenda, draft),
        teams: parseTeams(data.teams),
        // 분석이 끝나기 전에 창이 닫혀도 끝난 회의로 보이지 않게 먼저 적어 둔다.
        analysis: recordOf(base, 'pending'),
      });
      finish();
    } catch (e) {
      setStopped({ message: '회의를 저장하지 못했습니다. ' + reason(e) });
      setBusy(false);
      return;
    }
    setMeetingId(m.id);
    await proceed(m, 'analysis', () =>
      meetingJob.run({
        kind: 'meeting',
        meeting: m,
        steps: ['analysis', 'demo'],
        earlier,
      })
    );
  }
  /** 작업이 끝나기를 기다려 시연으로 가거나, 멈춘 이유와 이어 할 단계를 남긴다. */
  async function proceed(m: Meeting, from: JobStep, run: () => Promise<JobView | undefined>) {
    setBusy(true);
    const latest = async () => (await meetings()).find((row) => row.id === m.id) ?? m;
    try {
      const job = await run();
      // 화면을 떠났으면 사용자를 시연으로 끌고 가지 않는다. 작업은 회의 화면에서 볼 수 있다.
      if (!job) return;
      if (job.outcome?.type === 'version') return await demo(m.id);
      if (job.outcome?.type === 'review')
        return setStopped({
          m: await latest(),
          message:
            '충돌하거나 달라진 항목 ' +
            job.outcome.open +
            '건을 확인해야 합니다. 회의 조회에서 제안과 근거를 보고 선택하면 시연을 만들 수 있습니다.',
        });
      const next = job.outcome?.type === 'analyzed' ? 'demo' : from;
      const canceled = job.state === 'canceled';
      setStopped({
        m: await latest(),
        next,
        message:
          next === 'demo'
            ? '시연을 만들지 못했습니다. 정리한 회의는 저장했습니다. ' +
              (canceled ? '사용자가 취소했습니다.' : failureOf(job))
            : (canceled ? '상세 분석을 취소했습니다. ' : '자세한 정리에 실패했습니다. ') +
              '확인한 초안으로 회의를 저장했습니다. ' +
              failureOf(job),
      });
    } catch (e) {
      setStopped({ m: await latest().catch(() => m), next: from, message: reason(e) });
    } finally {
      setBusy(false);
    }
  }
  return {
    editor,
    materials,
    setMaterials,
    readTime,
    warning,
    /** 지금 분석을 누르면 보낼 자료. */
    sources,
    review,
    /** 초안을 만드는 중인 작업. 새로고침한 뒤에도 이어서 보인다. */
    sketching: isActive(sketch.job) ? sketch.job : undefined,
    cancelSketch: () => void sketch.cancel(),
    /** 확인한 뒤 저장·분석·시연을 하는 중인지와 그 작업. */
    busy,
    job: busy && isActive(meetingJob.job) ? meetingJob.job : undefined,
    cancel: () => void meetingJob.cancel(),
    stopped,
    confirm,
    /** 멈춘 단계부터 다시 한다. 저장한 회의의 자료를 쓰므로 다시 붙이지 않는다. */
    resume: async () => {
      if (!stopped?.m || !stopped.next) return;
      const { m, next } = stopped;
      setStopped(null);
      await proceed(m, next, () =>
        canRetry(meetingJob.job)
          ? meetingJob.retry(m)
          : meetingJob.run({
              kind: 'meeting',
              meeting: m,
              steps: next === 'demo' ? ['demo'] : ['analysis', 'demo'],
            })
      );
    },
    /** 고치는 안건을 임시 저장한다. */
    keepEdits: (edits: Draft) => keep({ ...kept.current, edits }),
    /** 초안 창을 닫고 입력으로 돌아간다. */
    closeReview: () => {
      setReview(null);
      setStopped(null);
      keep({});
      sketch.cancel().catch(() => {});
    },
    openMeeting: (id: string) => created(id),
  };
}
