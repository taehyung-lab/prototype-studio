// 서버 작업을 실제 서버 프로세스와 PostgreSQL로 확인한다. AI는 가짜이고 가상 회의만 만들고 지운다.
// 빈 데이터베이스의 PGHOST·PGPORT·PGDATABASE·PGUSER와 쓰지 않는 STUDIO_PG_PORT를 주고 node --test로 실행한다.
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  appendFileSync,
} from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { createServer } from 'vite';

const port = Number(process.env.STUDIO_PG_PORT);
const dir = process.env.STUDIO_FAKE_AI;
if (dir) await serve();
else {
  const control = mkdtempSync(join(tmpdir(), 'studio-jobs-'));
  const hold = join(control, 'hold');
  const callsFile = join(control, 'calls');
  const calls = () =>
    existsSync(callsFile) ? readFileSync(callsFile, 'utf8').split('\n').filter(Boolean) : [];
  const ids = [];
  let db, child;
  const boot = () =>
    new Promise((done, fail) => {
      child = fork(fileURLToPath(import.meta.url), {
        env: { ...process.env, STUDIO_FAKE_AI: control },
        stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      });
      child.once('message', done);
      child.once('exit', (code) => fail(Error('서버 종료 ' + code)));
    });
  const kill = () =>
    new Promise((done) => {
      child.once('exit', done);
      child.kill('SIGKILL');
    });
  const post = (path, data, headers = {}) =>
    new Promise((done, fail) => {
      const origin = 'http://127.0.0.1:' + port;
      const req = http.request(
        origin + '/__studio/' + path,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'sec-fetch-site': 'same-origin',
            origin,
            ...headers,
          },
        },
        async (res) => {
          let text = '';
          for await (const part of res) text += part;
          done({
            status: res.statusCode,
            body: /json/.test(res.headers['content-type']) ? JSON.parse(text) : text,
          });
        }
      );
      req.on('error', fail);
      req.end(JSON.stringify(data));
    });
  const jobs = async (data) => (await post('jobs', data)).body;
  const until = async (check, what) => {
    for (let i = 0; i < 300; i++) {
      const value = await check();
      if (value) return value;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw Error('시간 초과: ' + what);
  };
  const ended = (owner) =>
    until(async () => {
      const job = await jobs({ op: 'view', owner });
      return job && !['queued', 'running'].includes(job.state) && job;
    }, '작업 종료');
  const stored = async (id) =>
    (await db`select payload from public.studio_workshop where id=${id}`)[0]?.payload;
  const secret = '가상원문';
  /** 자료가 parts개 묶음으로 나뉘는 회의를 저장한다. */
  async function meeting(parts = 1) {
    const id = randomUUID();
    ids.push(id);
    const body =
      parts === 1
        ? secret
        : Array.from({ length: 11 }, () => secret + '가'.repeat(9000)).join('\n');
    const m = {
      id,
      stamp: 1,
      title: '작업 검증',
      date: '2026-01-01',
      summary: '',
      tasks: '',
      questions: '',
      revision: 1,
      ai: true,
      sources: Array.from({ length: parts }, (_, i) => ({
        name: '자료' + i,
        kind: '회의록',
        body,
      })),
      points: [{ id: 'R1', text: '조회', refs: [], status: '합의' }],
      comments: [],
      versions: [],
      analysis: { state: 'pending', at: '', sourceCount: parts },
    };
    assert.equal((await post('meetings', { op: 'save', meeting: m })).status, 200);
    return m;
  }
  const request = (m, steps = ['analysis'], rest = {}) => ({
    id: randomUUID(),
    owner: m.id,
    kind: 'meeting',
    meeting: m,
    steps,
    free: true,
    ...rest,
  });

  before(async () => {
    assert.ok(port > 0 && process.env.PGHOST && process.env.PGDATABASE);
    db = postgres({ max: 1, onnotice: () => {} });
    await boot();
  });
  after(async () => {
    child?.kill();
    await db`delete from public.studio_jobs where payload->>'owner' in ${db(ids)}`;
    await db`delete from public.studio_workshop where id in ${db(ids)}`;
    await db.end();
    rmSync(control, { recursive: true });
  });

  test('강제로 꺼진 서버를 다시 켜면 중단으로 보이고, 이어 하면 끝난 묶음 다음부터 시연까지 저장한다', async () => {
    const m = await meeting(5);
    writeFileSync(hold, '3');
    const job = await jobs({ op: 'start', request: request(m, ['analysis', 'demo']) });
    await until(() => calls().length === 3, '셋째 묶음');
    const [row] = await db`select payload from public.studio_jobs where id=${job.id}`;
    assert.equal(Object.keys(row.payload.results).length, 2);
    assert.equal(JSON.stringify(row.payload).includes(secret), false);
    await kill();
    rmSync(hold);
    await boot();
    const stopped = await jobs({ op: 'view', owner: m.id });
    assert.equal(stopped.state, 'stopped');
    assert.equal(stopped.problem.code, 'restart');
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(calls().length, 3, '사용자가 이어 하기 전에는 AI를 부르지 않는다');
    await jobs({ op: 'retry', id: job.id, owner: m.id });
    const done = await ended(m.id);
    assert.equal(done.state, 'done');
    // 끝난 2 + 끊긴 1 + 남은 3 + 합치기 1 + 시연 1
    assert.equal(calls().length, 8);
    const saved = await stored(m.id);
    assert.equal(saved.versions.length, 1);
    assert.equal(saved.analysis.state, 'done');
    assert.equal(saved.stamp, done.stamp);
    const [kept] = await db`select payload from public.studio_jobs where id=${job.id}`;
    assert.deepEqual(kept.payload.results, {});
  });

  test('DB 저장만 실패하면 다시 할 때 AI를 부르지 않는다', async () => {
    const m = await meeting();
    await db.unsafe(
      `create or replace function public.studio_test_refuse() returns trigger language plpgsql as $$ begin raise exception 'refused'; end $$;
       create trigger studio_test_refuse before update on public.studio_workshop for each row execute function public.studio_test_refuse()`
    );
    let used;
    try {
      const job = await jobs({ op: 'start', request: request(m) });
      const failed = await ended(m.id);
      assert.equal(failed.problem.code, 'save');
      assert.equal((await stored(m.id)).stamp, 1);
      used = calls().length;
      await db.unsafe('drop trigger studio_test_refuse on public.studio_workshop');
      await jobs({ op: 'retry', id: job.id, owner: m.id });
    } finally {
      await db.unsafe(
        'drop trigger if exists studio_test_refuse on public.studio_workshop; drop function public.studio_test_refuse()'
      );
    }
    assert.equal((await ended(m.id)).state, 'done');
    assert.equal(calls().length, used);
    assert.equal((await stored(m.id)).stamp, 2);
  });

  test('두 번 누르거나 접수 응답을 받지 못해도 작업은 하나다', async () => {
    const m = await meeting();
    const used = calls().length;
    const same = request(m);
    writeFileSync(hold, String(used + 1));
    const [a, b, c] = await Promise.all([
      jobs({ op: 'start', request: same }),
      jobs({ op: 'start', request: same }),
      jobs({ op: 'start', request: { ...same, id: randomUUID() } }),
    ]);
    assert.equal(b.id, a.id);
    assert.equal(c.id, a.id);
    rmSync(hold);
    assert.equal((await ended(m.id)).state, 'done');
    assert.equal(calls().length, used + 1);
  });

  test('분석 중 다른 창이 남긴 의견은 지키고, 바꾼 안건은 덮지 않고 멈춘다', async () => {
    for (const [change, state] of [
      [
        { comments: [{ id: 'c', version: 1, target: '', text: '다른 창 의견', replies: [] }] },
        'done',
      ],
      [{ points: [{ id: 'R1', text: '다른 창 안건' }] }, 'conflict'],
    ]) {
      const m = await meeting();
      const used = calls().length;
      writeFileSync(hold, String(used + 1));
      await jobs({ op: 'start', request: request(m) });
      await until(() => calls().length > used, 'AI 실행');
      const edited = await post('meetings', { op: 'save', meeting: { ...m, ...change, stamp: 2 } });
      assert.equal(edited.status, 200);
      rmSync(hold);
      assert.equal((await ended(m.id)).state, state);
      const saved = await stored(m.id);
      for (const [key, value] of Object.entries(change)) assert.deepEqual(saved[key], value);
      assert.equal(calls().length, used + 1);
    }
  });

  test('접수 직후 연결이 끊기는 것은 취소가 아니다', async () => {
    const m = await meeting();
    const used = calls().length;
    writeFileSync(hold, String(used + 1));
    const origin = 'http://127.0.0.1:' + port;
    const headers = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', origin };
    const req = http.request(origin + '/__studio/jobs', { method: 'POST', headers });
    req.on('error', () => {});
    req.end(JSON.stringify({ op: 'start', request: request(m) }));
    await until(() => calls().length > used, 'AI 실행');
    req.destroy();
    rmSync(hold);
    assert.equal((await ended(m.id)).state, 'done');
  });

  test('다른 사이트와 다른 회의에서는 작업을 만들거나 보거나 멈출 수 없다', async () => {
    const m = await meeting();
    const other = await meeting();
    const used = calls().length;
    const start = { op: 'start', request: request(m) };
    for (const headers of [
      { origin: 'https://example.com', 'sec-fetch-site': 'cross-site' },
      { 'sec-fetch-site': 'none' },
      { host: 'example.com' },
      { 'content-type': 'text/plain' },
    ])
      assert.equal((await post('jobs', start, headers)).status, 403);
    // 회의 내용과 접수한 회의 번호가 다르면 받지 않는다.
    const mixed = { op: 'start', request: { ...request(m), owner: other.id } };
    assert.equal((await post('jobs', mixed)).status, 409);
    assert.equal((await post('jobs', { op: 'start', request: { id: 'x' } })).status, 422);
    assert.equal(calls().length, used);
    const job = await jobs(start);
    for (const op of ['cancel', 'retry', 'result']) {
      const res = await post('jobs', { op, id: job.id, owner: other.id });
      assert.deepEqual([res.status, res.body.code], [409, 'unknown']);
    }
    assert.equal(await jobs({ op: 'view', owner: other.id }), null);
    assert.equal((await ended(m.id)).state, 'done');
    // 오래된 화면에서 접수하면 시작하지 않는다.
    assert.equal((await post('jobs', { op: 'start', request: request(m) })).body.code, 'stale');
  });
}

/** 검사용 서버. hold 파일에 적힌 번째 호출은 파일이 없어질 때까지 답하지 않는다. */
async function serve() {
  const vite = await createServer({
    configFile: false,
    server: { middlewareMode: true, ws: false },
    appType: 'custom',
    optimizeDeps: { noDiscovery: true },
  });
  const { studioAI } = await vite.ssrLoadModule('/server/studio-ai.ts');
  const { workspace } = await vite.ssrLoadModule('/server/workspace.ts');
  const ask = async (task, input, signal) => {
    const calls = join(dir, 'calls');
    appendFileSync(calls, task + '\n');
    const n = readFileSync(calls, 'utf8').split('\n').length - 1;
    const hold = join(dir, 'hold');
    while (existsSync(hold) && Number(readFileSync(hold, 'utf8')) === n) {
      signal.throwIfAborted();
      await new Promise((r) => setTimeout(r, 20));
    }
    if (task === 'layout')
      return {
        summary: '시연',
        css: '',
        html: '<section data-screen="a"><button id="find" data-point="R1" data-go="a">조회</button></section>',
      };
    return {
      title: '작업 검증',
      summary: '정리',
      tasks: '',
      questions: '',
      teams: [],
      points: input.existing.map(({ id, text }) => ({
        id,
        text,
        refs: ['S1:1'],
        status: '합의',
        scope: '반영',
        owner: '',
        conflict: '',
        plan: { state: '', note: '', refs: [] },
      })),
    };
  };
  const app = await createServer({
    configFile: false,
    mode: 'mock',
    logLevel: 'silent',
    plugins: [workspace(), studioAI(ask)],
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port, strictPort: true },
  });
  await app.listen();
  process.send('ready');
}
