import { describe, expect, it, vi } from 'vitest';
import type { JobView } from '../src/features/workshop/model/ai-job';
import { makeMeeting, type Meeting, type Source } from '../src/features/workshop/model/meeting';
import { emptyDraft } from '../src/features/workshop/model/revision';
import { createJobs, type JobRecord, type JobStore } from './jobs';

// 서버 작업의 접수, 부분 재사용, 저장, 취소, 재시작을 가상 자료와 가짜 AI로 확인한다.
type Call = { task: string; input: Record<string, unknown> };
const point = (id: string, text: string, ref: string) => ({
  id,
  text,
  refs: [ref],
  status: '합의',
  scope: '반영',
  owner: '',
  conflict: '',
  plan: { state: '', note: '', refs: [] },
});
const answer = ({ task, input }: Call): unknown => {
  if (task === 'agenda')
    return { title: '초안', summary: '방향', items: [{ text: '조회', status: '합의' }] };
  if (task === 'minutes')
    return {
      title: '가상 회의',
      summary: '정리',
      tasks: '',
      questions: '',
      teams: [],
      points: (input.existing as { id: string; text: string }[]).map((p) =>
        point(p.id, p.text, 'S1:1')
      ),
    };
  return {
    summary: '시연',
    css: '',
    html: '<section data-screen="a"><button id="find" data-point="R1" data-go="a">조회</button></section>',
  };
};
/** 다른 검사와 함께 돌면 느려지므로 기본 1초보다 오래 기다린다. */
const waitFor = <T>(check: () => T | Promise<T>) => vi.waitFor(check, { timeout: 4000 });
/** 원하는 때에 답하거나 실패시키는 AI. fail에 넣은 번째 호출만 실패한다. */
function fakeAI() {
  const calls: Call[] = [];
  const fail = new Map<number, string>();
  /** hold가 있으면 after번째 다음 호출부터 풀어 줄 때까지 답하지 않는다. */
  const gate = { hold: undefined as Promise<void> | undefined, after: 0 };
  const state = { running: 0, most: 0, answer };
  const ask = async (task: string, input: unknown, signal: AbortSignal) => {
    const call = { task, input: input as Record<string, unknown> };
    calls.push(call);
    const n = calls.length;
    state.most = Math.max(state.most, ++state.running);
    try {
      if (gate.hold && n > gate.after)
        await Promise.race([
          gate.hold,
          new Promise((_, no) => signal.addEventListener('abort', () => no(Error('aborted')))),
        ]);
      await Promise.resolve();
      if (fail.has(n)) throw Error(fail.get(n));
      return state.answer(call);
    } finally {
      state.running--;
    }
  };
  return { ask, calls, fail, gate, state };
}
/** DB를 흉내 내는 저장소. 재시작해도 남으며 JSON으로 복사해 화면 객체와 섞이지 않는다. */
function fakeStore() {
  const copy = <T>(x: T) => JSON.parse(JSON.stringify(x)) as T;
  const meetings = new Map<string, Meeting>();
  const jobs = new Map<string, JobRecord>();
  const broken = { commit: 0, lostReply: 0, read: 0 };
  const store: JobStore = {
    list: () => Promise.resolve(copy([...jobs.values()])),
    read: async (id) => {
      if (broken.read-- > 0) throw Error('연결 끊김');
      return jobs.has(id) ? copy(jobs.get(id)!) : undefined;
    },
    put: async (job) => void jobs.set(job.id, copy(job)),
    remove: async (ids) => ids.forEach((id) => jobs.delete(id)),
    meeting: async (id) => (meetings.has(id) ? copy(meetings.get(id)!) : undefined),
    commit: async (m, base, job) => {
      if (broken.commit-- > 0) throw Error('연결 끊김');
      if ((meetings.get(m.id)?.stamp ?? 0) !== base) return false;
      meetings.set(m.id, copy(m));
      jobs.set(job.id, copy(job));
      if (broken.lostReply-- > 0) throw Error('응답 유실');
      return true;
    },
  };
  return { store, meetings, jobs, broken };
}
const block = (name: string): Source => ({
  name,
  kind: '회의록',
  body: Array.from({ length: 11 }, () => name + '가'.repeat(9000)).join('\n'),
});
/** 묶음 다섯 개로 나뉘는 회의. */
const big = (): Meeting => ({
  ...makeMeeting('큰 회의', '2026-01-01', ['가', '나', '다', '라', '마'].map(block)),
  points: [{ id: 'R1', text: '조회', refs: [], status: '합의' }],
  ai: true,
  stamp: 1,
  analysis: { state: 'pending', at: '', sourceCount: 5 },
});
const small = (): Meeting => ({
  ...big(),
  ...{ id: crypto.randomUUID(), sources: [{ name: '회의', body: '조회한다', kind: '회의록' }] },
});
const start = (m: Meeting, steps: ('analysis' | 'demo')[] = ['analysis'], rest = {}) => ({
  id: crypto.randomUUID(),
  owner: m.id,
  kind: 'meeting' as const,
  meeting: m,
  steps,
  free: true,
  ...rest,
});
const active = (v?: JobView) => v?.state === 'queued' || v?.state === 'running';
const ended = (jobs: ReturnType<typeof createJobs>, owner: string) =>
  waitFor(async () => {
    const view = await jobs.view(owner);
    expect(active(view)).toBe(false);
    return view!;
  });
const code = (p: Promise<unknown>) =>
  p.then(
    () => 'ok',
    (e: { code?: string }) => e.code
  );

describe('안건을 많이 빠뜨린 답', () => {
  const agendas = Array.from({ length: 10 }, (_, i) => ({
    id: 'R' + (i + 1),
    text: '안건 ' + (i + 1),
    refs: [],
    status: '합의' as const,
  }));
  /** 부를 때마다 counts개의 안건만 돌려준다. */
  async function analyzed(counts: number[], points: Meeting['points'] = agendas, fail?: string) {
    const ai = fakeAI(),
      db = fakeStore(),
      m = { ...small(), points };
    db.meetings.set(m.id, m);
    if (fail) ai.fail.set(2, fail);
    ai.state.answer = (call) => {
      const full = answer(call) as { points: unknown[] };
      return { ...full, points: full.points.slice(0, counts[ai.calls.length - 1]) };
    };
    const jobs = createJobs({ ask: ai.ask, store: db.store });
    await jobs.start(start(m));
    const view = await ended(jobs, m.id);
    const missing = db.meetings.get(m.id)!.points.filter((p) => p.review?.includes('누락')).length;
    return { calls: ai.calls.length, state: view.state, missing, log: view.log.map((l) => l.code) };
  }
  it('절반 넘게 빠뜨리면 한 번만 더 묻고 더 많이 담긴 답을 쓴다', async () => {
    expect(await analyzed([1, 10])).toMatchObject({ calls: 2, state: 'done', missing: 0 });
    expect((await analyzed([1, 10])).log.slice(0, 2)).toEqual(['incomplete', 'ok']);
    expect(await analyzed([4, 1])).toMatchObject({ calls: 2, state: 'done', missing: 6 });
    expect(await analyzed([1, 3])).toMatchObject({ calls: 2, state: 'done', missing: 7 });
  });
  it('절반이 있거나 안건이 적으면 다시 묻지 않는다', async () => {
    expect(await analyzed([5])).toMatchObject({ calls: 1, missing: 5 });
    expect(await analyzed([1], agendas.slice(0, 3))).toMatchObject({ calls: 1, missing: 2 });
  });
  it('다시 묻다가 실패하면 먼저 받은 답을 쓴다', async () => {
    expect(await analyzed([4], agendas, 'provider')).toMatchObject({
      calls: 2,
      state: 'done',
      missing: 6,
    });
  });
  it('다시 묻는 중에 취소하면 저장하지 않는다', async () => {
    const ai = fakeAI(),
      db = fakeStore(),
      m = { ...small(), points: agendas };
    db.meetings.set(m.id, m);
    ai.state.answer = (call) => {
      const full = answer(call) as { points: unknown[] };
      return { ...full, points: full.points.slice(0, 1) };
    };
    ai.gate.hold = new Promise(() => {});
    ai.gate.after = 1;
    const jobs = createJobs({ ask: ai.ask, store: db.store });
    const { id } = await jobs.start(start(m));
    await waitFor(() => expect(ai.calls).toHaveLength(2));
    const view = await jobs.cancel({ id, owner: m.id });
    expect(view.state).toBe('canceled');
    expect(view.log.map((l) => l.code)).toEqual(['incomplete', 'canceled']);
    expect(db.meetings.get(m.id)!.points.every((p) => !p.review)).toBe(true);
  });
});

describe('부분 완료와 재시도', () => {
  it('네 번째 묶음에서 실패하면 앞의 셋을 다시 부르지 않고 일곱 번 만에 끝난다', async () => {
    const ai = fakeAI(),
      db = fakeStore(),
      m = big();
    db.meetings.set(m.id, m);
    ai.fail.set(4, 'provider');
    const jobs = createJobs({ ask: ai.ask, store: db.store });
    const { id } = await jobs.start(start(m));
    const failed = await ended(jobs, m.id);
    expect(failed).toMatchObject({ state: 'stopped', problem: { code: 'provider' } });
    expect(failed.stopped).toMatch(/\d\/5/);
    expect(db.meetings.get(m.id)!.analysis).toMatchObject({ state: 'failed' });
    expect(ai.calls).toHaveLength(4);
    await jobs.retry({ id, owner: m.id });
    expect((await ended(jobs, m.id)).state).toBe('done');
    // 앞의 3 + 실패 1 + 남은 2 + 합치기 1
    expect(ai.calls).toHaveLength(7);
    expect(db.meetings.get(m.id)).toMatchObject({ analysis: { state: 'done' }, summary: '정리' });
    // 끝난 작업에는 중간 결과를 남기지 않는다.
    expect(db.jobs.get(id)!.results).toEqual({});
  });
  it('합치기만 실패하면 합치기만, 저장만 실패하면 저장만 다시 한다', async () => {
    const ai = fakeAI(),
      db = fakeStore(),
      m = big();
    db.meetings.set(m.id, m);
    ai.fail.set(6, 'provider');
    const jobs = createJobs({ ask: ai.ask, store: db.store });
    const { id } = await jobs.start(start(m));
    expect((await ended(jobs, m.id)).problem?.code).toBe('provider');
    db.broken.commit = 1;
    await jobs.retry({ id, owner: m.id });
    expect((await ended(jobs, m.id)).problem?.code).toBe('save');
    expect(ai.calls).toHaveLength(7);
    await jobs.retry({ id, owner: m.id });
    expect((await ended(jobs, m.id)).state).toBe('done');
    expect(ai.calls).toHaveLength(7);
  });
  it.each([0, 1])('저장은 됐는데 응답만 끊기면 한 번만 반영한다 · 확인 실패 %i번', async (read) => {
    const ai = fakeAI(),
      db = fakeStore(),
      m = small();
    db.meetings.set(m.id, m);
    db.broken.lostReply = 1;
    db.broken.read = read;
    const jobs = createJobs({ ask: ai.ask, store: db.store });
    const added = [{ name: '2차', body: '추가 결정', kind: '회의록' as const }];
    const { id } = await jobs.start(start(m, ['analysis'], { added }));
    // 저장됐는지 바로 확인하면 끝난 것이고, 확인도 못 하면 멈춘 뒤 다시 할 때 확인한다.
    expect((await ended(jobs, m.id)).state).toBe(read ? 'stopped' : 'done');
    if (read) await jobs.retry({ id, owner: m.id });
    expect((await ended(jobs, m.id)).state).toBe('done');
    expect(db.meetings.get(m.id)!.sources).toHaveLength(2);
    expect(db.meetings.get(m.id)!.stamp).toBe(2);
    expect(ai.calls).toHaveLength(1);
  });
  it('검증에 실패한 응답은 재사용하지 않는다', async () => {
    const ai = fakeAI(),
      m = small();
    const good = ai.state.answer;
    ai.state.answer = () => ({ points: 'x' });
    const jobs = createJobs({ ask: ai.ask });
    const { id } = await jobs.start(start(m));
    expect((await ended(jobs, m.id)).problem?.code).toBe('invalid');
    ai.state.answer = good;
    await jobs.retry({ id, owner: m.id });
    expect((await ended(jobs, m.id)).state).toBe('done');
    expect(ai.calls).toHaveLength(2);
  });
  it('자료 순서나 확인한 안건이 바뀌면 이전 묶음을 쓰지 않는다', async () => {
    const ai = fakeAI(),
      db = fakeStore(),
      m = big();
    db.meetings.set(m.id, m);
    ai.fail.set(4, 'provider');
    const jobs = createJobs({ ask: ai.ask, store: db.store });
    const { id } = await jobs.start(start(m));
    await ended(jobs, m.id);
    const now = db.meetings.get(m.id)!;
    db.meetings.set(m.id, {
      ...now,
      stamp: now.stamp + 1,
      points: [{ ...now.points[0]!, text: '예매번호로 조회' }],
    });
    await jobs.retry({ id, owner: m.id });
    expect((await ended(jobs, m.id)).state).toBe('done');
    expect(ai.calls).toHaveLength(4 + 6);
  });
  it('다른 회의에 같은 자료를 등록해도 결과를 나누지 않는다', async () => {
    const ai = fakeAI(),
      jobs = createJobs({ ask: ai.ask });
    const a = small(),
      b = { ...a, id: crypto.randomUUID() };
    await jobs.start(start(a));
    await ended(jobs, a.id);
    await jobs.start(start(b));
    await ended(jobs, b.id);
    expect(ai.calls).toHaveLength(2);
  });
});

describe('접수, 순서, 취소', () => {
  it('중복 클릭은 같은 작업을 돌려주고 끝난 뒤의 재생성은 새 시도다', async () => {
    const ai = fakeAI(),
      m = small(),
      jobs = createJobs({ ask: ai.ask });
    const request = start(m);
    const [a, b, c] = await Promise.all([
      jobs.start(request),
      jobs.start(request),
      jobs.start({ ...request, id: crypto.randomUUID() }),
    ]);
    expect([b.id, c.id]).toEqual([a.id, a.id]);
    expect(await code(jobs.start(start(m, ['demo'])))).toBe('active');
    const done = await ended(jobs, m.id);
    expect(ai.calls).toHaveLength(1);
    await jobs.acknowledge({ id: a.id, owner: m.id, revision: done.unsaved });
    await jobs.start(start({ ...m, stamp: 2 }));
    await ended(jobs, m.id);
    expect(ai.calls).toHaveLength(2);
  });
  it('여러 회의를 정한 수만큼 함께 실행하고, 넘치면 순서를 알리며 한도를 넘으면 받지 않는다', async () => {
    const ai = fakeAI();
    let open = () => {};
    ai.gate.hold = new Promise((done) => (open = done));
    const jobs = createJobs({ ask: ai.ask, maxActive: 4, parallel: 2 });
    const list = [small(), small(), small(), small()];
    for (const m of list) await jobs.start(start(m));
    await waitFor(async () =>
      expect((await jobs.view(list[3]!.id))!).toMatchObject({ state: 'queued', ahead: 2 })
    );
    expect((await jobs.view(list[1]!.id))!).toMatchObject({ state: 'running', ahead: 0 });
    expect(await code(jobs.start(start(small())))).toBe('full');
    open();
    for (const m of list) expect((await ended(jobs, m.id)).state).toBe('done');
    expect(ai.state.most).toBe(2);
    expect(ai.calls).toHaveLength(4);
  });
  it('한 회의의 묶음도 함께 묻고, 답이 온 순서와 상관없이 자료 순서대로 합친다', async () => {
    const ai = fakeAI(),
      m = big();
    const open: (() => void)[] = [];
    const ask: typeof ai.ask = async (task, input, signal) => {
      const { sources = '' } = input as { sources?: string };
      const name = /^S\d+:\d+ (.)/m.exec(sources)?.[1];
      if (name) await new Promise<void>((done) => open.push(done));
      const found = (await ai.ask(task, input, signal)) as object;
      return name ? { ...found, summary: name } : found;
    };
    const jobs = createJobs({ ask, parallel: 4 });
    await jobs.start(start(m));
    await waitFor(() => expect(open).toHaveLength(4));
    expect((await jobs.view(m.id))!.rows[0]!.label).toContain('0/5묶음 끝남');
    // 넷째부터 거꾸로 답한다. 한 자리가 비면 다섯째가 들어온다.
    for (const done of open.slice().reverse()) done();
    await waitFor(() => expect(open).toHaveLength(5));
    await waitFor(async () =>
      expect((await jobs.view(m.id))!.rows[0]!.label).toContain('4/5묶음 끝남')
    );
    open[4]!();
    expect((await ended(jobs, m.id)).state).toBe('done');
    const merge = ai.calls.at(-1)!.input.sections as { summary: string }[];
    expect(merge.map((x) => x.summary)).toEqual(['가', '나', '다', '라', '마']);
  });
  it('같은 회의의 묶음끼리 기다린 시간은 순서 대기로 적지 않는다', async () => {
    const ai = fakeAI();
    const slow: typeof ai.ask = async (...asked) => {
      await new Promise((done) => setTimeout(done, 30));
      return ai.ask(...asked);
    };
    const jobs = createJobs({ ask: slow, parallel: 1 });
    const [a, b] = [big(), small()];
    await jobs.start(start(a));
    await waitFor(() => expect(ai.calls.length).toBeGreaterThan(0));
    await jobs.start(start(b));
    const waited = async (m: Meeting) =>
      (await ended(jobs, m.id)).log
        .filter((l) => l.step === 'part')
        .reduce((sum, l) => sum + (l.queuedMs ?? 0), 0);
    expect(await waited(a)).toBeLessThan(30);
    expect(await waited(b)).toBeGreaterThan(60);
  });
  it('묶음 하나가 실패하면 묻던 답은 받아 두고 아직 보내지 않은 묶음은 보내지 않는다', async () => {
    const ai = fakeAI(),
      db = fakeStore(),
      m = big();
    db.meetings.set(m.id, m);
    ai.fail.set(1, 'quota');
    let open = () => {};
    ai.gate.hold = new Promise((done) => (open = done));
    const jobs = createJobs({ ask: ai.ask, store: db.store, parallel: 2 });
    const { id } = await jobs.start(start(m));
    // 둘을 함께 묻고 있을 때 첫째가 실패한다.
    await waitFor(() => expect(ai.calls).toHaveLength(2));
    open();
    const failed = await ended(jobs, m.id);
    expect(failed).toMatchObject({ state: 'stopped', problem: { code: 'quota' } });
    expect(failed.stopped).toMatch(/\d\/5/);
    expect(ai.calls).toHaveLength(2);
    await jobs.retry({ id, owner: m.id });
    expect((await ended(jobs, m.id)).state).toBe('done');
    // 처음 2 + 남은 4 + 합치기 1
    expect(ai.calls).toHaveLength(7);
  });
  it('취소하면 대기·실행을 멈추고 중간 결과를 지우며 다음 작업은 계속한다', async () => {
    const ai = fakeAI(),
      db = fakeStore(),
      a = big(),
      b = big();
    db.meetings.set(a.id, a);
    db.meetings.set(b.id, b);
    let open = () => {};
    ai.gate.hold = new Promise((done) => (open = done));
    ai.gate.after = 2;
    const jobs = createJobs({ ask: ai.ask, store: db.store });
    const first = await jobs.start(start(a));
    // 첫 작업이 묶음 둘을 끝내고 나머지 셋을 함께 묻고 있을 때 둘째 작업을 접수한다.
    await waitFor(() => expect(ai.calls).toHaveLength(5));
    await waitFor(() => expect(Object.keys(db.jobs.get(first.id)!.results)).toHaveLength(2));
    await jobs.start(start(b));
    expect((await jobs.cancel({ id: first.id, owner: a.id })).state).toBe('canceled');
    expect(db.jobs.get(first.id)!.results).toEqual({});
    expect(db.meetings.get(a.id)!.analysis).toMatchObject({ state: 'failed' });
    open();
    expect((await ended(jobs, b.id)).state).toBe('done');
    expect(await code(jobs.retry({ id: first.id, owner: a.id }))).toBe('ended');
  });
  it('작업 번호를 알아도 다른 회의의 작업은 보거나 멈추지 못한다', async () => {
    const jobs = createJobs({ ask: fakeAI().ask }),
      m = small();
    const { id } = await jobs.start(start(m));
    const other = { id, owner: small().id };
    expect(await code(jobs.cancel(other))).toBe('unknown');
    expect(await code(jobs.retry(other))).toBe('unknown');
    expect(await code(jobs.result(other))).toBe('unknown');
    expect(await jobs.view(other.owner)).toBeUndefined();
  });
});

describe('저장 충돌과 재시작', () => {
  it('분석 중 의견만 달리면 그 의견을 지키며 저장하고, 안건이 바뀌면 멈추고 묻는다', async () => {
    for (const [change, state, calls] of [
      [{ comments: [{ id: 'c', version: 1, target: '', text: '의견', replies: [] }] }, 'done', 1],
      [{ points: [{ id: 'R1', text: '다른 창에서 고친 조회' }] }, 'conflict', 1],
    ] as const) {
      const ai = fakeAI(),
        db = fakeStore(),
        m = small();
      db.meetings.set(m.id, m);
      let open = () => {};
      ai.gate.hold = new Promise((done) => (open = done));
      const jobs = createJobs({ ask: ai.ask, store: db.store });
      const { id } = await jobs.start(start(m));
      await waitFor(() => expect(ai.calls).toHaveLength(1));
      db.meetings.set(m.id, { ...m, ...(change as unknown as Partial<Meeting>), stamp: 2 });
      open();
      expect((await ended(jobs, m.id)).state).toBe(state);
      expect(ai.calls).toHaveLength(calls);
      expect(db.meetings.get(m.id)).toMatchObject(change);
      if (state !== 'conflict') continue;
      // 사용자가 누르면 지금 내용을 기준으로 다시 분석한다.
      await jobs.retry({ id, owner: m.id });
      expect((await ended(jobs, m.id)).state).toBe('done');
      expect(db.meetings.get(m.id)!.points[0]!.id).toBe('R1');
      expect(ai.calls).toHaveLength(2);
    }
  });
  it('저장한 적 없는 예시 회의도 접수하면서 저장하고 시연을 만든다', async () => {
    const db = fakeStore(),
      m = { ...small(), stamp: 0 };
    const jobs = createJobs({ ask: fakeAI().ask, store: db.store });
    await jobs.start(start(m, ['demo']));
    expect((await ended(jobs, m.id)).stamp).toBe(2);
    expect(db.meetings.get(m.id)!.versions).toHaveLength(1);
  });
  it('오래된 화면에서 접수한 작업은 시작하지 않는다', async () => {
    const db = fakeStore(),
      m = small();
    db.meetings.set(m.id, { ...m, stamp: 5 });
    const jobs = createJobs({ ask: fakeAI().ask, store: db.store });
    expect(await code(jobs.start(start(m)))).toBe('stale');
  });
  it('서버가 다시 시작되면 실행 중이던 작업을 중단으로 보이고 끝난 묶음부터 잇는다', async () => {
    const ai = fakeAI(),
      db = fakeStore(),
      m = big();
    db.meetings.set(m.id, m);
    ai.gate.hold = new Promise(() => {});
    ai.gate.after = 2;
    const before = createJobs({ ask: ai.ask, store: db.store });
    const { id } = await before.start(start(m, ['analysis', 'demo']));
    await waitFor(() => expect(Object.keys(db.jobs.get(id)!.results)).toHaveLength(2));
    await before.close();
    ai.gate.hold = undefined;
    const used = ai.calls.length;
    const after = createJobs({ ask: ai.ask, store: db.store });
    expect(await after.view(m.id)).toMatchObject({
      state: 'stopped',
      problem: { code: 'restart' },
    });
    // 원문은 회의에 있으므로 작업 기록에 다시 복사하지 않는다.
    expect(JSON.stringify(db.jobs.get(id)!.request)).not.toContain('가가가');
    const kept = Object.keys(db.jobs.get(id)!.results).length;
    await after.retry({ id, owner: m.id });
    expect((await ended(after, m.id)).outcome).toMatchObject({ type: 'version', version: 1 });
    // 남은 묶음 + 합치기 + 시연
    expect(ai.calls.length - used).toBe(5 - kept + 2);
    expect(db.meetings.get(m.id)!.versions).toHaveLength(1);
  });
  it('합의가 충돌하면 분석까지만 저장하고 시연을 만들지 않는다', async () => {
    const ai = fakeAI(),
      db = fakeStore(),
      m = small();
    db.meetings.set(m.id, m);
    ai.state.answer = (c) => {
      const out = answer(c) as { points?: object[] };
      return c.task === 'minutes'
        ? { ...out, points: out.points!.map((p) => ({ ...p, conflict: '회차마다 다름' })) }
        : out;
    };
    const jobs = createJobs({ ask: ai.ask, store: db.store });
    await jobs.start(start(m, ['analysis', 'demo']));
    expect((await ended(jobs, m.id)).outcome).toEqual({ type: 'review', open: 1 });
    expect(ai.calls.map((c) => c.task)).toEqual(['minutes']);
    expect(db.meetings.get(m.id)!.versions).toHaveLength(0);
  });
});

describe('DB가 없을 때', () => {
  it('창이 닫혀 있어도 끝까지 만들고, 받아 저장했다고 알릴 때까지 보관한다', async () => {
    const ai = fakeAI(),
      m = small(),
      jobs = createJobs({ ask: ai.ask });
    const { id } = await jobs.start(start(m, ['analysis', 'demo']));
    const view = await ended(jobs, m.id);
    expect(view).toMatchObject({ state: 'done', saves: 'browser', unsaved: 2 });
    const { meeting } = await jobs.result({ id, owner: m.id });
    expect(meeting).toMatchObject({ stamp: 1, analysis: { state: 'done' } });
    expect(meeting.versions).toHaveLength(1);
    await jobs.acknowledge({ id, owner: m.id, revision: 2 });
    expect((await jobs.view(m.id))!.unsaved).toBe(0);
    expect(await code(jobs.result({ id, owner: m.id }))).toBe('ended');
  });
  it('그사이 브라우저의 회의가 바뀌었으면 AI를 다시 부르지 않고 새 내용 위에 얹는다', async () => {
    const ai = fakeAI(),
      m = small(),
      jobs = createJobs({ ask: ai.ask });
    const { id } = await jobs.start(start(m, ['analysis', 'demo']));
    await ended(jobs, m.id);
    const local: Meeting = { ...m, stamp: 2, tasks: '', attempts: [] };
    local.comments = [{ id: 'c', version: 1, target: '', text: '의견', replies: [] }];
    await jobs.rebase({ id, owner: m.id, meeting: local });
    await ended(jobs, m.id);
    const { meeting } = await jobs.result({ id, owner: m.id });
    expect(meeting).toMatchObject({ stamp: 2, comments: [{ text: '의견' }] });
    expect(meeting.versions).toHaveLength(1);
    expect(ai.calls).toHaveLength(2);
  });
  it('분석을 먼저 받아 저장해도 뒤이은 시연이 그 저장 번호를 잇는다', async () => {
    const ai = fakeAI(),
      m = small(),
      jobs = createJobs({ ask: ai.ask });
    let open = () => {};
    ai.gate.hold = new Promise((done) => (open = done));
    ai.gate.after = 1;
    const added = [{ name: '2차', body: '추가', kind: '회의록' as const }];
    const { id } = await jobs.start(start(m, ['analysis', 'demo'], { added }));
    await waitFor(async () => expect((await jobs.view(m.id))!.unsaved).toBe(1));
    const first = await jobs.result({ id, owner: m.id });
    await jobs.acknowledge({ id, owner: m.id, revision: first.revision });
    open();
    await ended(jobs, m.id);
    const last = await jobs.result({ id, owner: m.id });
    expect(last.meeting).toMatchObject({ stamp: 2, versions: [{ kind: 'check' }] });
    expect(last.meeting.sources).toHaveLength(2);
  });
  it('덧붙인 자료는 저장하기 전에 회의가 바뀌어도 빠지지 않는다', async () => {
    const ai = fakeAI(),
      m = small(),
      jobs = createJobs({ ask: ai.ask });
    const added = [{ name: '2차', body: '추가', kind: '회의록' as const }];
    const { id } = await jobs.start(start(m, ['analysis'], { added }));
    await ended(jobs, m.id);
    await jobs.rebase({ id, owner: m.id, meeting: { ...m, stamp: 9 } });
    const { meeting } = await jobs.result({ id, owner: m.id });
    expect(meeting).toMatchObject({ stamp: 9, sources: [{ name: '회의' }, { name: '2차' }] });
    expect(ai.calls).toHaveLength(1);
  });
  it('받지 않은 결과는 정한 시간이 지나면 지운다', async () => {
    let now = 0;
    const m = small(),
      jobs = createJobs({ ask: fakeAI().ask, now: () => now, keepMs: 1000 });
    await jobs.start(start(m));
    await ended(jobs, m.id);
    now = 2000;
    expect(await jobs.view(m.id)).toBeUndefined();
  });
});

describe('초안, 수정, 기록', () => {
  it('초안 작업은 창을 다시 열어도 받을 수 있다', async () => {
    const jobs = createJobs({ ask: fakeAI().ask });
    const owner = 'draft:' + crypto.randomUUID();
    const sources = [{ name: '회의', body: '조회', kind: '회의록' as const }];
    await jobs.start({
      id: crypto.randomUUID(),
      owner,
      kind: 'draft',
      title: '',
      teams: [],
      sources,
    });
    expect((await ended(jobs, owner)).outcome).toMatchObject({
      type: 'draft',
      agenda: { title: '초안' },
    });
  });
  it('같은 화면이면 버전 대신 시도를 남기고 요청을 돌려준다', async () => {
    const jobs = createJobs({ ask: fakeAI().ask }),
      m = small();
    const { id } = await jobs.start(start(m, ['demo']));
    await ended(jobs, m.id);
    const { meeting } = await jobs.result({ id, owner: m.id });
    await jobs.acknowledge({ id, owner: m.id, revision: 1 });
    const again = await jobs.start(
      start({ ...meeting, stamp: 2 }, ['demo'], { draft: { ...emptyDraft, request: '검색 추가' } })
    );
    expect((await ended(jobs, m.id)).outcome).toMatchObject({ type: 'unchanged', base: 1 });
    const next = (await jobs.result({ id: again.id, owner: m.id })).meeting;
    expect(next.versions).toHaveLength(1);
    expect(next.attempts![0]!.requested[0]!.text).toBe('검색 추가');
  });
  it('대기·실행·크기·결과만 기록하고 원문은 기록하지 않는다', async () => {
    const lines: string[] = [];
    const ai = fakeAI(),
      m = small(),
      jobs = createJobs({ ask: ai.ask, onLog: (x) => lines.push(JSON.stringify(x)) });
    ai.fail.set(1, 'quota');
    // 초안 작업이 이미 적은 읽기 시간은 화면에만 보이고 서버 기록에 두 번 적지 않는다.
    const earlier = [
      { step: 'read', ms: 12000, logged: true },
      { step: 'review', ms: 30000 },
    ];
    const { id } = await jobs.start(start(m, ['analysis'], { earlier }));
    await ended(jobs, m.id);
    await jobs.retry({ id, owner: m.id });
    const { log } = await ended(jobs, m.id);
    expect(log.map((x) => [x.step, x.code])).toEqual([
      ['read', 'ok'],
      ['review', 'ok'],
      ['part', 'quota'],
      ['part', 'ok'],
      ['store', 'ok'],
    ]);
    expect(log[0]!.ms).toBe(12000);
    expect(log[2]).toMatchObject({ queuedMs: expect.any(Number), ms: expect.any(Number) });
    expect(log[2]!.size).toBeGreaterThan(0);
    // 이미 기록한 읽기 시간을 뺀 네 줄이다.
    expect(lines).toHaveLength(4);
    expect(lines.join()).not.toMatch(/조회|가상/);
  });
});
