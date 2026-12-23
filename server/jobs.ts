import { ZodError } from 'zod';
import {
  isActive,
  problemCodes,
  problemMessage,
  recordOf,
  type JobKey,
  type JobLog,
  type JobOutcome,
  type JobProblem,
  type JobRequest,
  type JobRow,
  type JobState,
  type JobStep,
  type JobView,
  type ReadMode,
} from '../src/features/workshop/model/ai-job';
import {
  applyDemo,
  applyMinutes,
  demoCall,
  draftPlan,
  minutesPlan,
  unreadScope,
  type AiCall,
  type AiTask,
  type AnalysisPlan,
} from '../src/features/workshop/model/ai-work';
import { reuseProblem } from '../src/features/workshop/model/changed-sources';
import { unresolvedPoints } from '../src/features/workshop/model/decision';
import { prefersLayout } from '../src/features/workshop/model/generation-input';
import type { Meeting, Source } from '../src/features/workshop/model/meeting';
import {
  emptyDraft,
  requestedItems,
  type RevisionDraft,
} from '../src/features/workshop/model/revision';

/**
 * AI 작업 실행기. 접수하면 화면이 닫혀도 묶음 분석, 합치기, 저장, 시연까지 끝낸다.
 * 검증을 통과한 AI 응답은 보낸 내용의 지문과 함께 보관해, 다시 할 때 내용이 그대로인 단계는 부르지 않는다.
 * 저장소(store)가 있으면 회의와 작업 기록을 서버가 저장하고, 없으면 화면이 받아 갈 때까지 메모리에 둔다.
 */
export type AskAI = (task: AiTask, input: unknown, signal: AbortSignal) => Promise<unknown>;
export type JobStore = {
  list: () => Promise<JobRecord[]>;
  read: (id: string) => Promise<JobRecord | undefined>;
  put: (job: JobRecord) => Promise<void>;
  remove: (ids: string[]) => Promise<void>;
  meeting: (id: string) => Promise<Meeting | undefined>;
  /** 회의와 작업 기록을 함께 저장한다. 회의의 저장 번호가 base가 아니면 아무것도 저장하지 않고 false를 준다. */
  commit: (meeting: Meeting, base: number, job: JobRecord) => Promise<boolean>;
};
/** 저장하는 작업 기록. 회의 원문은 복사하지 않고 owner로 찾는다. */
export type JobRecord = JobKey & {
  kind: JobRequest['kind'];
  request: {
    steps: JobStep[];
    added?: Source[];
    read?: ReadMode;
    draft?: RevisionDraft;
    free?: boolean;
  };
  /** 같은 요청을 두 번 접수했는지 가리는 지문. */
  fingerprint: string;
  state: JobState;
  finished: JobStep[];
  stamp: number;
  /** 보낸 내용의 지문 → 검증한 AI 응답. */
  results: Record<string, unknown>;
  problem?: JobProblem;
  stopped?: string;
  outcome?: JobOutcome;
  log: JobLog[];
  updatedAt: number;
};
type Job = {
  record: JobRecord;
  rows: JobRow[];
  startedAt: number;
  /** DB가 없을 때 작업이 들고 있는 회의와 초안 자료. */
  meeting?: Meeting;
  draftInput?: Extract<JobRequest, { kind: 'draft' }>;
  /** 화면이 아직 받아 저장하지 않은 단계와 결과 번호. */
  unsaved: (JobStep | 'record')[];
  revision: number;
  /** 저장 요청의 응답이 끊겨 저장됐는지 모른다. 확인하기 전에는 기록을 덮지 않는다. */
  unsure: boolean;
  controller: AbortController;
  running: Promise<void>;
  /** 보냈거나 자리를 기다리는 요청 수. */
  asking: number;
};

export class JobError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(problemMessage(code));
    this.code = code;
  }
}
/** 회의가 바뀌어 AI에 다시 물어야 한다. 사용자가 확인하기 전에는 부르지 않는다. */
class NeedsReview extends Error {}

/** 저장소가 필드 순서를 바꿔도 같은 값이 되게 이름순으로 적는다. */
const stable = (value: unknown) =>
  JSON.stringify(value, (_, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)))
      : x
  );
async function fingerprint(value: unknown) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stable(value)));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** AI를 parallel개까지 함께 실행하는 줄. 자리가 없으면 먼저 온 순서로 기다리고, 취소하면 줄에서 빠진다. */
function createLine(parallel: number) {
  const waiting: { owner: JobRecord; enter: () => void }[] = [];
  let running = 0;
  /** 끝난 자리를 기다리던 요청에 그대로 넘긴다. */
  const next = () => {
    const first = waiting.shift();
    if (first) first.enter();
    else running--;
  };
  return {
    ahead(owner: JobRecord) {
      const at = waiting.findIndex((w) => w.owner === owner);
      return at < 0 ? 0 : at + 1;
    },
    async enter(owner: JobRecord, signal: AbortSignal) {
      signal.throwIfAborted();
      if (running >= parallel)
        await new Promise<void>((enter, reject) => {
          const place = { owner, enter };
          waiting.push(place);
          signal.addEventListener('abort', () => {
            const at = waiting.indexOf(place);
            if (at < 0) return;
            waiting.splice(at, 1);
            reject(signal.reason as Error);
          });
        });
      else running++;
      return next;
    },
  };
}

export function createJobs({
  ask,
  store,
  /** 지시문·모델·응답 형식의 판. 바뀌면 이전 응답을 다시 쓰지 않는다. */
  edition = '',
  maxActive = 10,
  /** 함께 실행하는 AI 요청 수. 회의가 달라도, 한 회의의 묶음끼리도 이만큼까지 동시에 묻는다. */
  parallel = 4,
  /** 중단된 작업과 받지 않은 결과를 보관하는 시간. */
  keepMs = store ? 7 * 86400000 : 6 * 3600000,
  maxKept = 20,
  now = Date.now,
  onLog = () => {},
}: {
  ask: AskAI;
  store?: JobStore;
  edition?: string;
  maxActive?: number;
  parallel?: number;
  keepMs?: number;
  maxKept?: number;
  now?: () => number;
  onLog?: (entry: JobLog & { job: string }) => void;
}) {
  const jobs = new Map<string, Job>();
  const line = createLine(parallel);
  let closing = false;
  let loading: Promise<void> | undefined;

  const active = (job: Job) => isActive(job.record);
  const latest = (owner: string) =>
    [...jobs.values()].filter((j) => j.record.owner === owner).at(-1);

  /** 이전 서버가 남긴 작업. 실행 중이던 것은 멈춘 것으로 보이고, 이어서 할지는 사용자가 정한다. */
  function load() {
    loading ??= (async () => {
      for (const record of (await store?.list()) ?? []) {
        // 마지막 저장까지 마치고 꺼졌으면 끝난 작업이다.
        if (isActive(record) && record.kind === 'meeting' && !nextStep(record)) {
          record.state = 'done';
          record.results = {};
        } else if (isActive(record)) {
          record.state = 'stopped';
          record.problem = {
            code: 'restart',
            message: problemMessage('restart'),
            step: record.kind === 'draft' ? 'draft' : (nextStep(record) ?? 'analysis'),
          };
        }
        jobs.set(record.id, {
          record,
          rows: [],
          startedAt: record.updatedAt,
          unsaved: [],
          revision: 0,
          unsure: false,
          controller: new AbortController(),
          running: Promise.resolve(),
          asking: 0,
        });
      }
    })().catch((e: unknown) => {
      // DB가 잠시 끊긴 것이면 다음 요청에서 다시 읽는다.
      loading = undefined;
      throw e;
    });
    return loading;
  }
  /** 오래된 작업을 지우고, 화면이 받지 않은 결과가 메모리를 계속 차지하지 않게 수를 제한한다. */
  async function sweep() {
    const idle = [...jobs.values()].filter((j) => !active(j));
    const old = idle.filter(
      (j, i) => now() - j.record.updatedAt > keepMs || (!store && i < idle.length - maxKept)
    );
    if (!old.length) return;
    for (const j of old) jobs.delete(j.record.id);
    await store?.remove(old.map((j) => j.record.id)).catch(() => {});
  }
  const ready = async () => {
    await load();
    await sweep();
  };
  /** 진행 기록은 재시작에 대비한 사본이다. 저장하지 못해도 메모리의 작업은 계속한다. */
  async function keep(job: Job) {
    job.record.updatedAt = now();
    if (!job.unsure) await store?.put(job.record).catch(() => {});
  }
  function find({ id, owner }: JobKey) {
    const job = jobs.get(id);
    // 접수 번호만으로는 다른 회의의 작업을 볼 수 없다.
    if (!job || job.record.owner !== owner) throw new JobError('unknown');
    return job;
  }
  const nextStep = (r: JobRecord) => r.request.steps.find((s) => !r.finished.includes(s));

  function write(job: Job, entry: Omit<JobLog, 'at'>, logged = false) {
    const line = { at: new Date(now()).toISOString(), ...entry };
    job.record.log.push(line);
    if (!logged) onLog({ job: job.record.id, ...line });
  }
  function enterRow(job: Job, key: string, label?: string) {
    const at = job.rows.findIndex((r) => r.key === key);
    job.rows.forEach((r, i) => (r.state = i < at ? 'done' : i === at ? 'now' : 'wait'));
    if (label) job.rows[at]!.label = label;
  }
  const spend = (job: Job, key: string, ms: number) => {
    const row = job.rows.find((r) => r.key === key);
    if (row) row.ms = (row.ms ?? 0) + ms;
  };

  type Mode = { signal: AbortSignal; cachedOnly: boolean };
  /** 함께 묻던 묶음이 실패해, 아직 보내지 않은 요청을 보내지 않고 그만둔 것. */
  class Halted extends Error {}
  /**
   * AI에 묻는다. 같은 내용을 이미 물어 검증까지 마쳤으면 그 응답을 쓴다.
   * 다뤄야 할 안건을 절반 넘게 빠뜨린 답이면 한 번만 더 묻고 더 많이 담긴 답을 쓴다.
   */
  async function request<T>(
    job: Job,
    step: string,
    call: AiCall<T>,
    mode: Mode,
    halted = () => false
  ): Promise<T> {
    const { record } = job;
    const { signal } = mode;
    const key = await fingerprint([edition, call.task, call.input]);
    const size = JSON.stringify(call.input).length;
    if (key in record.results) {
      write(job, { step, ms: 0, size, reused: true, code: 'ok' });
      return call.read(record.results[key]);
    }
    if (mode.cachedOnly) throw new NeedsReview();
    const queued = now();
    // 같은 작업의 묶음끼리 기다리는 것은 순서 대기로 세지 않는다.
    const first = !job.asking++;
    if (first) record.state = 'queued';
    const leave = await line.enter(record, signal).catch((e: unknown) => {
      job.asking--;
      throw e;
    });
    if (halted()) {
      job.asking--;
      leave();
      throw new Halted();
    }
    const entered = now();
    let started = entered;
    const done = (code: string) => {
      const ms = now() - started;
      write(job, {
        step,
        queuedMs: first && started === entered ? entered - queued : 0,
        ms,
        size,
        code,
      });
    };
    let value: T;
    const once = async () => {
      const raw = await ask(call.task, call.input, signal);
      signal.throwIfAborted();
      const value = call.read(raw);
      return { raw, value, share: call.coverage?.(value) ?? 1 };
    };
    try {
      record.state = 'running';
      let best = await once();
      if (best.share < 0.5) {
        done('incomplete');
        started = now();
        const again = await once().catch(() => undefined);
        signal.throwIfAborted();
        if (again && again.share > best.share) best = again;
      }
      value = best.value;
      record.results[key] = best.raw;
      done('ok');
    } catch (e) {
      const problem = problemOf(e, signal);
      done(problem.code);
      throw Object.assign(Error(problem.message, { cause: e }), { code: problem.code });
    } finally {
      job.asking--;
      leave();
    }
    await keep(job);
    return value;
  }
  /** 단계 하나를 실행하고, 묶음을 함께 돌려도 실제로 지나간 시간을 적는다. */
  async function timed<T>(job: Job, row: string, run: () => Promise<T>) {
    const started = now();
    try {
      return await run();
    } finally {
      spend(job, row, now() - started);
    }
  }
  /**
   * 묶음을 함께 묻고 모두 끝나면 합친다. 하나가 실패하면 아직 보내지 않은 묶음은 보내지 않고,
   * 이미 묻고 있는 묶음은 답을 받아 둔다. 다시 할 때 그 묶음을 또 묻지 않기 위해서다.
   */
  async function analyze<T>(job: Job, plan: AnalysisPlan<T>, name: string, mode: Mode) {
    const { parts, merge } = plan;
    if (!merge) job.rows = job.rows.filter((r) => r.key !== 'merge');
    let finished = 0;
    let failed: string | undefined;
    const progress = () => {
      const label = merge ? finished + '/' + parts.length + '묶음 끝남' : parts[0]!.label;
      job.record.stopped = label;
      enterRow(job, 'part', name + ' ' + label);
    };
    progress();
    const answers = await timed(job, 'part', () =>
      Promise.allSettled(
        parts.map(async ({ label, call }) => {
          try {
            const answer = await request(job, 'part', call, mode, () => failed !== undefined);
            finished++;
            progress();
            return answer;
          } catch (e) {
            if (!(e instanceof Halted)) failed ??= label;
            throw e;
          }
        })
      )
    );
    const problem = answers.find((x) => x.status === 'rejected' && !(x.reason instanceof Halted));
    if (problem?.status === 'rejected') {
      job.record.stopped = failed;
      throw problem.reason;
    }
    const sections = answers.flatMap((x) => (x.status === 'fulfilled' ? [x.value] : []));
    if (!merge) return sections[0]!;
    job.record.stopped = '묶음 ' + sections.length + '개 합치기';
    enterRow(job, 'merge', job.record.stopped);
    return timed(job, 'merge', () => request(job, 'merge', merge(sections), mode));
  }

  async function currentMeeting(job: Job) {
    const m = store ? await store.meeting(job.record.owner) : job.meeting;
    if (!m) throw new JobError('unknown');
    return m;
  }
  /** 응답이 끊긴 저장이 실제로는 됐는지 DB의 작업 기록으로 확인한다. 됐으면 그 기록을 따른다. */
  async function landed({ record }: Job) {
    const kept = await store!.read(record.id);
    if (!kept || kept.stamp <= record.stamp) return false;
    const { finished, stamp, outcome, request } = kept;
    Object.assign(record, { finished, stamp, outcome, request });
    return true;
  }
  async function settle(job: Job) {
    if (!job.unsure) return;
    await landed(job).catch(() => {
      throw new JobError('save');
    });
    job.unsure = false;
  }
  /** 회의를 저장한다. 다른 창이 먼저 고쳤으면 false. DB가 없으면 화면이 받아 갈 결과로 둔다. */
  async function commit(job: Job, next: Meeting, step: JobStep | 'record', outcome?: JobOutcome) {
    const { record } = job;
    if (!store) {
      if (step !== 'record') record.finished = [...record.finished, step];
      if (outcome) record.outcome = outcome;
      // 만드는 사이 화면이 앞 단계를 저장했으면 그 저장 번호를 잇는다.
      job.meeting = { ...next, stamp: job.meeting!.stamp };
      job.unsaved.push(step);
      job.revision++;
      return true;
    }
    const base = next.stamp;
    const saved: JobRecord = {
      ...record,
      ...(step !== 'record' && { finished: [...record.finished, step] }),
      ...(outcome && { outcome }),
      // 회의에 들어간 자료를 작업 기록에 겹쳐 두지 않는다.
      ...(step === 'analysis' && { request: { ...record.request, added: undefined } }),
      stamp: base + 1,
      updatedAt: now(),
    };
    try {
      if (await store.commit({ ...next, stamp: base + 1 }, base, saved)) {
        Object.assign(record, saved);
        return true;
      }
      return await landed(job);
    } catch (e) {
      try {
        if (await landed(job)) return true;
      } catch {
        job.unsure = true;
      }
      throw Object.assign(Error(problemMessage('save'), { cause: e }), { code: 'save' });
    }
  }
  async function runStep(job: Job, step: JobStep, mode: Mode) {
    const { request: asked } = job.record;
    const m = await currentMeeting(job);
    if (step === 'analysis') {
      const added = asked.added ?? [];
      const all = [...m.sources, ...added];
      const full: Meeting = {
        ...m,
        sources: asked.read === 'all' ? all.map((s) => ({ ...s, lookup: undefined })) : all,
      };
      // 바뀐 자료만 읽을 조건이 안 되면 고른 것과 달리 전체를 읽는다.
      const reused = asked.read === 'changed' && !!added.length && !reuseProblem(m, added);
      const from = reused ? m.sources.length : 0;
      const result = await analyze(job, minutesPlan(full, from), '상세 분석', mode);
      const unread = unreadScope(full, result, from);
      enterRow(job, 'store');
      const revision = added.length || m.versions.length ? m.revision + 1 : m.revision;
      const next = {
        ...applyMinutes(full, result, from),
        revision,
        analysis: recordOf(full, 'done', {
          ...(reused && { reused }),
          ...(unread.length && { unread }),
        }),
      };
      return { next, outcome: { type: 'analyzed' } as JobOutcome };
    }
    const open = unresolvedPoints(m.points).length;
    if (open) return { outcome: { type: 'review', open } as JobOutcome };
    const draft = asked.draft ?? emptyDraft;
    const base = m.versions.length;
    enterRow(
      job,
      'demo',
      base
        ? '수정 시연 만들기 · v' + base + ' 기준 · 요청 ' + requestedItems(m, draft).length + '건'
        : '시연 만들기'
    );
    const v = await timed(job, 'demo', () =>
      request(job, 'demo', demoCall(m, draft, asked.free ?? prefersLayout(m)), mode)
    );
    enterRow(job, 'storeDemo');
    const { meeting, outcome } = applyDemo(m, v);
    return { next: meeting, outcome };
  }

  function problemOf(e: unknown, signal: AbortSignal) {
    if (signal.aborted) return { code: 'canceled', message: '사용자가 취소했습니다.' };
    if (e instanceof ZodError) return { code: 'invalid', message: problemMessage('invalid') };
    const { code, message } = e as { code?: string; message: string };
    if (code && (code === 'other' || problemCodes.includes(code))) return { code, message };
    return problemCodes.includes(message)
      ? { code: message, message: problemMessage(message) }
      : { code: 'other', message };
  }
  /** 끝난 분석을 다시 하다 멈춘 것과, 회의에 넣지 않은 자료의 실패는 지금 정리를 무효로 만들지 않는다. */
  async function markStopped(job: Job, reason: string) {
    const { record } = job;
    if (record.request.added?.length || job.unsure) return;
    const m = await currentMeeting(job);
    if (m.analysis?.state === 'done') return;
    const analysis = recordOf(m, 'failed', { stopped: record.stopped, reason });
    await commit(job, { ...m, analysis }, 'record');
  }
  /** 다시 쓸 일이 없는 중간 결과와 보관하던 자료를 지운다. 측정 기록과 결과 요약만 남는다. */
  function clean(job: Job) {
    job.record.results = {};
    job.record.request = { steps: job.record.request.steps };
    job.meeting = undefined;
    job.draftInput = undefined;
    job.unsaved = [];
  }

  async function work(job: Job, only: JobStep[] | undefined, cachedOnly: boolean) {
    const { record } = job;
    const { signal } = job.controller;
    let step: JobProblem['step'] = 'draft';
    try {
      if (record.kind === 'draft') {
        const input = job.draftInput;
        if (!input) throw new JobError('restart');
        const plan = draftPlan(input.sources, input.title, input.teams);
        const agenda = await analyze(job, plan, '초안 만들기', { signal, cachedOnly });
        record.outcome = { type: 'draft', agenda };
      } else {
        for (const wanted of only ?? record.request.steps) {
          if (record.finished.includes(wanted)) continue;
          step = wanted;
          let onlyKept = cachedOnly;
          for (;;) {
            signal.throwIfAborted();
            const { next, outcome } = await runStep(job, wanted, { signal, cachedOnly: onlyKept });
            if (!next) {
              record.outcome = outcome;
              break;
            }
            signal.throwIfAborted();
            const started = now();
            const row = wanted === 'analysis' ? 'store' : 'storeDemo';
            let code = 'save';
            try {
              const saved = await commit(job, next, wanted, outcome);
              code = saved ? 'ok' : 'conflict';
              if (saved) break;
            } finally {
              spend(job, row, now() - started);
              write(job, { step: row, ms: now() - started, code });
            }
            // 다른 창이 먼저 저장했다. 보낸 내용이 그대로일 때만 받은 응답을 새 회의에 얹는다.
            onlyKept = true;
          }
        }
      }
      record.state = 'done';
      record.problem = record.stopped = undefined;
      job.rows.forEach((r) => (r.state = 'done'));
      if (store || !job.unsaved.length) clean(job);
    } catch (e) {
      // 서버가 꺼지는 중이면 '실행 중'으로 남겨, 다시 켰을 때 중단된 작업으로 보이게 한다.
      if (closing) return;
      const code = e instanceof NeedsReview ? 'conflict' : undefined;
      const problem = code ? { code, message: problemMessage(code) } : problemOf(e, signal);
      record.problem = { ...problem, step };
      if (step === 'analysis' && code !== 'conflict')
        await markStopped(job, problem.message).catch(() => {});
      record.state =
        problem.code === 'canceled' ? 'canceled' : code === 'conflict' ? 'conflict' : 'stopped';
      if (record.state === 'canceled' && !job.unsaved.length) clean(job);
      else if (record.state === 'canceled') record.results = {};
    }
    await keep(job);
  }
  function begin(
    job: Job,
    { only, cachedOnly = false }: { only?: JobStep[]; cachedOnly?: boolean } = {}
  ) {
    const { steps } = job.record.request;
    job.record.state = 'running';
    job.record.problem = undefined;
    job.controller = new AbortController();
    job.startedAt = now();
    const analysis: JobRow[] = [
      { key: 'part', label: '상세 분석', state: 'wait', cancelable: true },
      { key: 'merge', label: '묶음 합치기', state: 'wait', cancelable: true },
    ];
    job.rows =
      job.record.kind === 'draft'
        ? analysis.map((r) => (r.key === 'part' ? { ...r, label: '초안 만들기' } : r))
        : [
            ...(steps.includes('analysis')
              ? [...analysis, { key: 'store', label: '정리 저장', state: 'wait' as const }]
              : []),
            ...(steps.includes('demo')
              ? [
                  { key: 'demo', label: '시연 만들기', state: 'wait' as const, cancelable: true },
                  { key: 'storeDemo', label: '화면 비교와 저장', state: 'wait' as const },
                ]
              : []),
          ];
    if (job.record.finished.includes('analysis')) enterRow(job, 'demo');
    job.running = work(job, only, cachedOnly);
    return job.running;
  }

  function view(job: Job): JobView {
    const { record } = job;
    const { id, owner, kind, state, problem, stopped, outcome, stamp, log, request } = record;
    return structuredClone({
      id,
      owner,
      kind,
      state,
      rows: job.rows,
      ahead: line.ahead(record),
      elapsedMs: now() - job.startedAt,
      problem,
      stopped,
      outcome,
      steps: request.steps,
      adding: request.added?.length ?? 0,
      saves: store ? ('server' as const) : ('browser' as const),
      stamp,
      unsaved: job.unsaved.length ? job.revision : 0,
      log,
    });
  }

  return {
    async start(input: JobRequest) {
      await ready();
      const meeting = input.kind === 'meeting' ? input.meeting : undefined;
      const print = await fingerprint({
        ...input,
        id: undefined,
        earlier: undefined,
        ...(meeting && { meeting: meeting.stamp }),
      });
      const saved = store && meeting && (await store.meeting(input.owner));
      // 여기부터 등록까지 기다리는 일이 없어야 두 번 누른 요청이 함께 들어오지 못한다.
      const known = jobs.get(input.id);
      if (known) return view(find(input));
      const previous = latest(input.owner);
      if (previous && active(previous)) {
        if (previous.record.fingerprint === print) return view(previous);
        throw new JobError('active');
      }
      if (previous?.unsaved.some((s) => s !== 'record')) throw new JobError('active');
      if (store && meeting && (saved?.stamp ?? 0) !== meeting.stamp) throw new JobError('stale');
      if ([...jobs.values()].filter(active).length >= maxActive) throw new JobError('full');
      const record: JobRecord = {
        id: input.id,
        owner: input.owner,
        kind: input.kind,
        request:
          input.kind === 'meeting'
            ? {
                steps: input.steps,
                added: input.added,
                read: input.read,
                draft: input.draft,
                free: input.free,
              }
            : { steps: [] },
        fingerprint: print,
        state: 'running',
        finished: [],
        stamp: meeting?.stamp ?? 0,
        // 멈춘 작업 대신 새로 시작해도 내용이 같은 단계는 다시 묻지 않는다.
        results: previous && previous.record.state !== 'done' ? previous.record.results : {},
        log: [],
        updatedAt: now(),
      };
      const job: Job = {
        record,
        rows: [],
        startedAt: now(),
        meeting: store ? undefined : meeting,
        draftInput: input.kind === 'draft' ? input : undefined,
        unsaved: [],
        revision: 0,
        unsure: false,
        controller: new AbortController(),
        running: Promise.resolve(),
        asking: 0,
      };
      if (previous) jobs.delete(previous.record.id);
      jobs.set(record.id, job);
      for (const { logged, ...entry } of input.earlier ?? [])
        write(job, { ...entry, code: 'ok' }, logged);
      if (previous) await store?.remove([previous.record.id]).catch(() => {});
      await keep(job);
      // 예시 회의는 저장된 적이 없으므로 접수할 때 먼저 저장한다.
      if (store && meeting?.stamp === 0)
        await commit(job, meeting, 'record').catch((e: unknown) => {
          jobs.delete(record.id);
          throw e;
        });
      void begin(job);
      return view(job);
    },
    /** 회의(또는 등록 초안)의 마지막 작업. */
    async view(owner: string) {
      await ready();
      const job = latest(owner);
      return job && view(job);
    },
    async cancel(key: JobKey) {
      await ready();
      const job = find(key);
      if (active(job)) {
        job.controller.abort(Error('canceled'));
        await job.running;
      } else if (!job.unsaved.length) {
        await settle(job);
        job.record.state = 'canceled';
        job.record.outcome = undefined;
        clean(job);
        await keep(job);
      }
      return view(job);
    },
    /** 멈춘 단계부터 잇는다. DB가 없으면 화면이 지금 저장된 회의를 함께 보낸다. */
    async retry({ meeting, ...key }: JobKey & { meeting?: Meeting }) {
      await ready();
      const job = find(key);
      const { record } = job;
      if (active(job)) return view(job);
      if (record.state !== 'stopped' && record.state !== 'conflict') throw new JobError('ended');
      await settle(job);
      if (active(job)) return view(job);
      if (!store && meeting && !job.unsaved.length) job.meeting = meeting;
      void begin(job);
      return view(job);
    },
    /** DB가 없을 때 화면이 저장할 회의. stamp는 이 결과가 기준으로 삼은 저장 번호다. */
    async result(key: JobKey) {
      await ready();
      const job = find(key);
      if (!job.unsaved.length || !job.meeting) throw new JobError('ended');
      return { meeting: job.meeting, revision: job.revision };
    },
    /** 화면이 revision까지 저장했다. 그 뒤에 나온 결과가 있으면 계속 보관한다. */
    async acknowledge({ revision, ...key }: JobKey & { revision: number }) {
      await ready();
      const job = find(key);
      const fresh = job.revision - revision;
      if (job.unsaved.length > fresh && job.meeting) {
        job.unsaved = job.unsaved.slice(job.unsaved.length - fresh);
        if (job.record.finished.includes('analysis') && !job.unsaved.includes('analysis'))
          job.record.request.added = undefined;
        job.meeting = { ...job.meeting, stamp: job.meeting.stamp + 1 };
        if (!active(job) && !job.unsaved.length && ['done', 'canceled'].includes(job.record.state))
          clean(job);
      }
      return view(job);
    },
    /** 화면의 회의가 그사이 바뀌었다. 아직 저장하지 않은 단계를 AI 호출 없이 새 회의에 다시 적용한다. */
    async rebase({ meeting, ...key }: JobKey & { meeting: Meeting }) {
      await ready();
      const job = find(key);
      if (active(job)) throw new JobError('active');
      if (!job.unsaved.length) throw new JobError('ended');
      const { record } = job;
      const { state, problem, stopped } = record;
      const redo = job.unsaved.filter((s) => s !== 'record');
      job.meeting = meeting;
      job.unsaved = [];
      if (redo.length) {
        record.finished = record.finished.filter((s) => !redo.includes(s));
        await begin(job, { only: redo, cachedOnly: true });
      }
      if (state !== 'done' && (record.state as JobState) === 'done') {
        // 앞 단계만 다시 적용한 것이므로 멈춘 이유를 되돌린다.
        record.state = state;
        record.problem = problem;
        record.stopped = stopped;
      }
      if (!redo.length && problem) await markStopped(job, problem.message);
      return view(job);
    },
    /** 서버를 끌 때 실행 중인 AI를 멈춘다. */
    async close() {
      closing = true;
      const all = [...jobs.values()].filter(active);
      for (const job of all) job.controller.abort(Error('closing'));
      await Promise.all(all.map((j) => j.running));
    },
  };
}
export type Jobs = ReturnType<typeof createJobs>;
