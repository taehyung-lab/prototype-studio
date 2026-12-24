import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { IncomingMessage } from 'node:http';
import ts from 'typescript';
import { z } from 'zod';
import type { Plugin } from 'vite';
import {
  countLinks,
  stillRules,
  unknownActions,
  keepAgreed,
  versionName,
  type ChangeRequest,
  type Demo,
  type DemoRecord,
  type DemoSummary,
  type DemoVersion,
  type DemoView,
  type DemoWork,
  type Note,
  type NoteText,
  type Proposal,
} from '../src/features/demos/model/demo';
import { openQuestions } from '../src/features/demos/model/plan';
import { demoSandbox } from '../src/features/demos/model/demo-address';
import { demoHtml } from '../src/features/demos/model/demo-html';
import type { ReadPicture } from '../src/features/demos/model/drawn-view';
import { toUnits, type DemoMaterial } from '../src/features/demos/model/materials';
import { seen } from '../src/features/demos/model/slices';
import { runCodex } from './codex';
import { pressEverything, type Checked } from './demo-check';
import { changeDemo, makeDemo, NeedsAnswer } from './demo-work';
import { readText, type PictureText } from './read-text';
import { localRequest, readBody } from './workspace';

/**
 * 시연의 저장과 작업. 폴더 하나(.studio)에 둔다. 저장소에는 올리지 않는다.
 *   demos/<id>/demo.json   제목, 자료, 버전 목록, 진행 상태
 *   demos/<id>/v<N>.json   버전의 내용. 한 번 쓰면 고치지 않는다(제안을 거절해 지우는 것만 예외)
 *   demos/<id>/now.json    만드는 중인 첫 시연
 *   readings/<지문>.json   시안에서 읽은 항목. 같은 그림이면 모든 시연이 나눠 쓴다
 *   demos/<id>/answers/    검증한 AI 답. 멈췄다 이어 할 때 같은 물음을 다시 묻지 않는다
 *   pictures/<지문>.jpg    같은 그림은 한 번만 저장한다
 *   pictures/<지문>.json   그 그림을 나눠 크게 본 그림(closeups)과 선명한 그림(sharp)의 지문
 *   pictures/<지문>.text.json  그림에서 읽은 글자와 자리
 */
export type AskAI = <T extends z.ZodType>(
  schema: T,
  prompt: string,
  pictures: string[],
  signal: AbortSignal
) => Promise<z.infer<T>>;
export class DemoError extends Error {
  readonly code: string;
  constructor(code: string, message = messages[code] ?? messages.other!) {
    super(message);
    this.code = code;
  }
}
/** AI가 코드에 적은 설명에는 원문이 섞일 수 있어, 화면에 주거나 내려받는 파일에서는 뺀다. */
function withoutComments(demo: Demo): Demo {
  // 설계서로 그린 화면의 코드는 앱이 만든 것이다.
  if (demo.specs) return demo;
  const clean = (code: string) =>
    /\/[/*]/.test(code)
      ? ts.transpileModule(code, {
          compilerOptions: {
            removeComments: true,
            target: ts.ScriptTarget.ESNext,
            module: ts.ModuleKind.ESNext,
          },
        }).outputText
      : code;
  return {
    ...demo,
    base: {
      ...demo.base,
      css: demo.base.css.replace(/\/\*[\s\S]*?\*\//g, ''),
      // 규칙은 함수 하나라 문장 끝의 ;를 떼어야 다시 값으로 쓸 수 있다.
      rules: demo.base.rules.map((r) => ({ ...r, code: clean(r.code).replace(/;\s*$/, '') })),
    },
    scripts: Object.fromEntries(Object.entries(demo.scripts).map(([u, s]) => [u, clean(s)])),
  };
}

const messages: Record<string, string> = {
  login: 'Codex 로그인이 필요합니다. 이 컴퓨터에서 로그인하세요.',
  missing: '서버에서 Codex 실행 파일을 찾지 못했습니다. 설치와 실행 경로를 확인하세요.',
  quota: 'Codex 사용 한도에 도달했습니다. 사용량을 확인하세요.',
  provider: 'Codex에서 결과를 받지 못했습니다. 네트워크 연결을 확인하고 이어서 하세요.',
  invalid: 'AI의 답이 정해진 형식과 달라 쓰지 않았습니다. 이어서 하면 그 부분만 다시 묻습니다.',
  browser:
    '버튼을 눌러 볼 브라우저를 열지 못했습니다. 터미널에서 pnpm exec playwright install chromium을 실행하세요.',
  edit: '화면 코드의 고칠 곳을 정확히 찾지 못해 시연을 바꾸지 않았습니다. 다시 시도하거나 요청을 나눠 주세요.',
  same: '요청으로 바뀐 것이 없어 새 버전을 만들지 않았습니다. 바꿀 화면과 내용을 더 자세히 적어 주세요.',
  worse:
    '고친 화면에서 새 문제가 나와 시연을 바꾸지 않았습니다. 이전 버전은 그대로입니다. 요청을 나눠 다시 시도해 주세요.',
  restart: '서버가 다시 시작되어 멈췄습니다. 이어서 하면 끝난 부분은 다시 묻지 않습니다.',
  canceled: '취소했습니다.',
  active: '이 시연의 다른 작업이 진행 중입니다.',
  stale: '그사이 새 버전이 생겼습니다. 최신 버전에서 다시 요청하세요.',
  unknown: '시연을 찾을 수 없습니다.',
  empty: '읽을 수 있는 자료가 없습니다.',
  known: '이미 등록한 자료와 같아 새로 넣을 것이 없습니다.',
  picture: '저장되지 않은 그림이 있습니다. 자료를 다시 올려 주세요.',
  other: '작업을 끝내지 못했습니다. 이어서 다시 시도하세요.',
};
const safeId = z.uuid();
const pictureName = z.string().regex(/^[0-9a-f]{64}$/);

export function createDemos({
  folder,
  ask,
  check = pressEverything,
  /** 그림에서 글자와 자리를 읽는다. 없으면 AI가 글자까지 읽고 화면을 새로 그린다. */
  readTextOf,
  /** 함께 부르는 AI 수. 여러 시연이 나눠 쓴다. */
  parallel = 16,
  onLog = () => {},
}: {
  folder: string;
  ask: AskAI;
  check?: (demo: Demo, signal: AbortSignal, source: string) => Promise<Checked>;
  readTextOf?: (path: string) => Promise<PictureText | undefined>;
  parallel?: number;
  onLog?: (entry: object) => void;
}) {
  const running = new Map<string, { stop: AbortController; finished: Promise<void> }>();
  const records = new Map<string, DemoRecord>();
  const at = (id: string, ...rest: string[]) => join(folder, 'demos', id, ...rest);
  const picturePath = (name: string) => join(folder, 'pictures', pictureName.parse(name) + '.jpg');

  const besidePath = (name: string, kind = '') =>
    join(folder, 'pictures', pictureName.parse(name) + kind + '.json');

  /** 쓰다 꺼져도 반쯤 쓴 파일이 남지 않게 다른 이름으로 쓰고 바꾼다. */
  async function write(path: string, value: unknown) {
    const temporary = path + '.' + randomUUID();
    await writeFile(temporary, JSON.stringify(value));
    await rename(temporary, path);
  }
  const read = async <T>(path: string) => JSON.parse(await readFile(path, 'utf8')) as T;
  /** 그림과 함께 저장한 다른 크기의 그림들. 크게 본 그림만 저장하던 때의 것도 읽는다. */
  const beside = async (name: string): Promise<{ closeups: string[]; sharp?: string }> => {
    const kept = await read<string[] | { closeups: string[]; sharp?: string }>(
      besidePath(name)
    ).catch(() => []);
    return Array.isArray(kept) ? { closeups: kept } : kept;
  };
  const sharpOf = async (name: string) => (await beside(name)).sharp ?? name;
  /** 이어진 그림들에서 읽은 글자와 자리를 화면에 보이는 크기로 맞춘다. 하나라도 읽지 못하면 없다. */
  async function textsOf(names: string[]): Promise<ReadPicture | undefined> {
    if (!readTextOf) return undefined;
    const pieces = await Promise.all(
      names.map(async (name) => {
        const sharp = await sharpOf(name);
        const path = besidePath(sharp, '.text');
        const kept = await read<PictureText>(path).catch(() => undefined);
        const found = kept ?? (await readTextOf(picturePath(sharp)));
        if (found && !kept) await write(path, found);
        return found;
      })
    );
    const width = Math.min(seen, pieces[0]?.width ?? 0);
    const all: ReadPicture = { width, pieces: [], texts: [] };
    let top = 0;
    for (const piece of pieces) {
      if (!piece) return undefined;
      const scale = width / piece.width;
      all.texts.push(
        ...piece.texts.map(({ text, box: [x, y, w, h], words }) => ({
          text,
          box: [x * scale, top + y * scale, w * scale, h * scale] as ReadPicture['texts'][0]['box'],
          words: words.map((word) => ({ ...word, x: word.x * scale, w: word.w * scale })),
        }))
      );
      all.pieces.push(piece.height * scale);
      top += piece.height * scale;
    }
    return all.texts.length ? all : undefined;
  }
  /** 시안의 항목을 따로 읽기 전에 만든 버전도 열리게 한다. 그 버전은 시안과 대조하지 않는다. */
  /** 정리글에 안건·팀·오간 이야기를 적기 전에 만든 버전이면 비워 둔다. */
  const oldText = <T extends NoteText>(n: T): T => ({
    ...n,
    adds: n.adds ?? [],
    topic: n.topic ?? '',
    teams: n.teams ?? [],
    talk: n.talk ?? '',
  });
  const readDemo = async (path: string): Promise<Demo> => {
    const demo = await read<Demo>(path);
    return {
      ...demo,
      items: demo.items ?? {},
      unsure: demo.unsure ?? ['이 버전은 시안과 맞춰 보기 전에 만들었습니다.'],
      notes: demo.notes.map(({ proposal, ...n }: Note & { proposal?: Omit<Proposal, 'id'> }) => {
        // 제안을 하나만 두던 때의 버전도 읽는다.
        const proposals = proposal ? [{ ...proposal, id: n.id + '-1' }] : n.proposals;
        return { ...oldText(n), ...(proposals && { proposals: proposals.map(oldText) }) };
      }),
    };
  };
  /** 진행 표시와 만드는 중인 시연은 자주 바뀐다. 시연마다 앞의 저장이 끝난 뒤 순서대로 쓴다. */
  const saving = new Map<string, Promise<void>>();
  function queue(id: string, file: string, value: unknown) {
    const copy = structuredClone(value);
    const next = (saving.get(id) ?? Promise.resolve())
      .catch(() => {})
      .then(() => write(at(id, file), copy));
    saving.set(id, next);
    return next;
  }
  const save = (r: DemoRecord) => queue(r.id, 'demo.json', r);
  let loading: Promise<void> | undefined;
  /** 이전 서버가 실행하던 작업은 멈춘 것으로 보이고, 이어서 할지는 사람이 정한다. */
  const load = () =>
    (loading ??= (async () => {
      await mkdir(join(folder, 'demos'), { recursive: true });
      await mkdir(join(folder, 'pictures'), { recursive: true });
      await mkdir(join(folder, 'readings'), { recursive: true });
      for (const id of await readdir(join(folder, 'demos'))) {
        const r = await read<DemoRecord>(at(id, 'demo.json')).catch(() => undefined);
        if (!r) continue;
        if (r.work?.state === 'running')
          Object.assign(r.work, { state: 'stopped', problem: messages.restart });
        records.set(id, r);
      }
    })().catch((e: unknown) => {
      loading = undefined;
      throw e;
    }));
  const find = async (id: string) => {
    await load();
    const r = records.get(id);
    if (!r) throw new DemoError('unknown');
    return r;
  };

  let busy = 0;
  const waiting: (() => void)[] = [];
  async function inLine<T>(signal: AbortSignal, run: () => Promise<T>) {
    if (busy >= parallel) await new Promise<void>((enter) => waiting.push(enter));
    else busy++;
    try {
      signal.throwIfAborted();
      return await run();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else busy--;
    }
  }
  /** 같은 물음의 답이 있으면 다시 묻지 않는다. 형식이 틀린 답은 한 번만 더 묻는다. */
  function asker(id: string, run: string, signal: AbortSignal) {
    return async <T extends z.ZodType>(
      name: string,
      schema: T,
      prompt: string,
      pictures: string[] = [],
      shared?: (answer: z.infer<T>) => boolean
    ): Promise<z.infer<T>> => {
      const key = createHash('sha256')
        .update(JSON.stringify([shared ? '' : run, z.toJSONSchema(schema), prompt, pictures]))
        .digest('hex');
      const path = shared
        ? join(folder, 'readings', key + '.json')
        : at(id, 'answers', key + '.json');
      const kept = await read(path).catch(() => undefined);
      const known = schema.safeParse(kept);
      if (kept !== undefined && known.success) return known.data;
      return inLine(signal, async () => {
        for (let again = false; ; again = true) {
          const started = Date.now();
          const log = (code: string) =>
            onLog({
              demo: id,
              step: name,
              ms: Date.now() - started,
              size: prompt.length,
              pictures: pictures.length,
              code,
            });
          try {
            const answer = await ask(schema, prompt, pictures.map(picturePath), signal);
            signal.throwIfAborted();
            log('ok');
            if (!shared || shared(answer)) await write(path, answer);
            return answer;
          } catch (e) {
            signal.throwIfAborted();
            log((e as Error).message.slice(0, 20));
            if (again || (e as Error).message !== 'invalid') throw e;
          }
        }
      });
    };
  }

  const products = (r: DemoRecord) =>
    Object.fromEntries(toUnits(r.materials).map((u) => [u.id, u.product]));
  async function finish(
    r: DemoRecord,
    demo: Demo,
    version: Omit<DemoVersion, 'number' | 'createdAt' | 'counts'>,
    ms: number,
    more: DemoMaterial[] = []
  ) {
    const materials = [...r.materials, ...more];
    const number = r.versions.length + 1;
    await write(at(r.id, 'v' + number + '.json'), demo);
    const rounds = more.length ? [...r.rounds, more.length] : r.rounds;
    const versions = [
      ...r.versions,
      {
        ...version,
        number,
        createdAt: new Date().toISOString(),
        counts: countLinks(demo, toUnits(materials)),
      },
    ];
    // 목록까지 저장한 뒤에만 자료와 버전을 더한다. 실패하면 끝나지 않은 것으로 보이고, 이어 해도 자료가 두 번 들어가지 않는다.
    const work: DemoWork = { ...r.work!, state: 'done', change: undefined, ms };
    await save({ ...r, materials, rounds, versions, work });
    Object.assign(r, { materials, rounds, versions });
    return work;
  }
  async function work(r: DemoRecord, signal: AbortSignal) {
    const job = r.work!;
    const started = Date.now();
    let ended: DemoWork;
    const tools = {
      ask: asker(r.id, job.run, signal),
      check: (demo: Demo, source: string) => check(demo, signal, source),
      // 크게 본 그림을 함께 저장하기 전에 넣은 자료에는 없다.
      closeups: async (name: string) => (await beside(name)).closeups,
      texts: textsOf,
      progress(step: string, done = 0, total = 0) {
        Object.assign(job, { step, done, total });
        void save(r).catch(() => {});
      },
      partial: (demo: Demo) =>
        void queue(r.id, 'now.json', demo)
          .then(() => (job.ready = (job.ready ?? 0) + 1))
          .catch(() => {}),
    };
    try {
      if (job.kind === 'make') {
        const demo = await makeDemo(tools, toUnits(r.materials));
        signal.throwIfAborted();
        ended = await finish(
          r,
          demo,
          { round: 1, request: '', summary: '첫 시연', changed: [] },
          Date.now() - started
        );
      } else {
        const change = job.change!;
        const latest = r.versions.at(-1)!;
        const more = change.materials ?? [];
        const round = latest.round + +!!more.length;
        const { demo, summary, changed } = await changeDemo(
          tools,
          await readDemo(at(r.id, 'v' + latest.number + '.json')),
          change,
          { round, units: toUnits(r.materials), added: toUnits(more, r.materials.length) }
        );
        signal.throwIfAborted();
        ended = await finish(
          r,
          demo,
          { round, request: change.text, summary, changed },
          Date.now() - started,
          more
        );
      }
    } catch (e) {
      const code = signal.aborted
        ? (signal.reason as Error).message
        : ((e as { code?: string }).code ?? (e as Error).message);
      const problem = e instanceof NeedsAnswer ? '확인이 필요합니다: ' + e.message : messages[code];
      if (!problem)
        onLog({
          demo: r.id,
          step: job.step,
          code: 'other',
          message: (e as Error).message.slice(0, 200),
        });
      // 답은 받았지만 쓸 수 없었다. 같은 답을 다시 꺼내면 또 멈춘다.
      const unusable = e instanceof NeedsAnswer || ['edit', 'worse', 'same'].includes(code);
      ended = {
        ...job,
        state: 'stopped',
        problem: problem ?? messages.other,
        ...(e instanceof NeedsAnswer && { question: e.message }),
        ...(unusable && { run: randomUUID() }),
      };
    }
    // 저장이 끝난 뒤에 끝났다고 알린다.
    await save({ ...r, work: ended }).catch(() => {});
    r.work = ended;
    running.delete(r.id);
  }
  function begin(r: DemoRecord) {
    const stop = new AbortController();
    const finished = work(r, stop.signal);
    running.set(r.id, { stop, finished });
  }
  async function checkPictures(materials: DemoMaterial[]) {
    const units = toUnits(materials);
    if (!units.length) throw new DemoError('empty');
    for (const p of new Set(units.flatMap((u) => u.pictures.map((x) => x.name))))
      await readFile(picturePath(p)).catch(() => {
        throw new DemoError('picture');
      });
  }
  const summary = ({ id, title, createdAt, versions, work }: DemoRecord): DemoSummary => ({
    id,
    title,
    createdAt,
    versions,
    work,
  });

  return {
    async list() {
      await load();
      return [...records.values()]
        .map(summary)
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    },
    /** 시연 하나와 최신 버전의 확인할 내용. */
    async view(id: string): Promise<DemoView> {
      const r = await find(id);
      const latest = r.versions.at(-1);
      const demo = latest && (await readDemo(at(id, 'v' + latest.number + '.json')));
      return {
        ...summary(r),
        materials: r.materials.map(({ name, type, gaps = [] }) => ({ name, type, gaps })),
        proposals: (demo?.notes ?? []).flatMap((n) =>
          (n.proposals ?? []).map((p) => ({
            id: p.id,
            note: n.id,
            text: n.text,
            // 글이 같으면 무엇이 다른지 드러나게 한다.
            proposal:
              p.text +
              (p.status === n.status ? '' : ` (${p.status})`) +
              (p.text === n.text && p.adds.length
                ? ' · 화면 항목: ' + p.adds.map((a) => a.text || a.replaces + ' 없애기').join(', ')
                : ''),
            round: p.round,
          }))
        ),
        problems: demo?.problems ?? [],
        unsure: demo?.unsure ?? [],
        unknown: demo ? unknownActions(demo) : [],
        questions: demo ? openQuestions(demo) : [],
        still: demo ? stillRules(demo) : [],
      };
    },
    /** 그림 하나를 내용의 지문으로 저장한다. */
    async picture(jpeg: string, closeups: string[] = [], sharp?: string) {
      await load();
      const bytes = Buffer.from(jpeg, 'base64');
      if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new DemoError('picture');
      const name = createHash('sha256').update(bytes).digest('hex');
      await writeFile(picturePath(name), bytes);
      if (closeups.length || sharp) await write(besidePath(name), { closeups, sharp });
      return { name };
    },
    async create(title: string, materials: DemoMaterial[]) {
      await load();
      await checkPictures(materials);
      const now = new Date().toISOString();
      const r: DemoRecord = {
        id: randomUUID(),
        title,
        createdAt: now,
        materials,
        rounds: [materials.length],
        versions: [],
        work: {
          run: randomUUID(),
          state: 'running',
          kind: 'make',
          step: '시작',
          done: 0,
          total: 0,
          startedAt: now,
        },
      };
      await mkdir(at(r.id, 'answers'), { recursive: true });
      await save(r);
      records.set(r.id, r);
      begin(r);
      return summary(r);
    },
    async change(id: string, change: ChangeRequest) {
      const r = await find(id);
      if (running.has(id)) throw new DemoError('active');
      if (!r.versions.length || change.base !== r.versions.length) throw new DemoError('stale');
      if (change.materials?.length) {
        // 이름과 링크가 달라도 내용이 같으면 같은 자료다.
        const content = ({ name: _, gaps: __, ...m }: DemoMaterial) =>
          JSON.stringify({ ...m, link: undefined });
        const known = new Set(r.materials.map(content));
        const materials = change.materials.filter((m) => !known.has(content(m)));
        if (!materials.length) throw new DemoError('known');
        change = { ...change, materials };
        await checkPictures(materials);
      }
      if (running.has(id)) throw new DemoError('active');
      r.work = {
        run: randomUUID(),
        state: 'running',
        kind: 'change',
        step: '시작',
        done: 0,
        total: 0,
        startedAt: new Date().toISOString(),
        change,
      };
      begin(r);
      await save(r);
      return summary(r);
    },
    /** 멈춘 곳부터 잇는다. answer는 되물은 것의 답이다. */
    async retry(id: string, answer = '') {
      const r = await find(id);
      if (!running.has(id) && r.work?.state === 'stopped') {
        const { question, change } = r.work;
        const text = [change?.text, `물음: ${question} 답: ${answer}`].filter(Boolean).join('\n');
        r.work = {
          ...r.work,
          question: undefined,
          ...(question && change && answer && { change: { ...change, text } }),
          state: 'running',
          problem: undefined,
          startedAt: new Date().toISOString(),
        };
        begin(r);
        await save(r);
      }
      return summary(r);
    },
    async cancel(id: string) {
      const r = await find(id);
      const job = running.get(id);
      job?.stop.abort(Error('canceled'));
      await job?.finished;
      return summary(r);
    },
    /** 새 자료의 다른 내용을 받아들이지 않고 기존 합의를 유지한다. */
    async keep(id: string, proposal: string) {
      const r = await find(id);
      if (running.has(id)) throw new DemoError('active');
      const path = at(id, 'v' + r.versions.length + '.json');
      const demo = await readDemo(path);
      await write(path, {
        ...demo,
        notes: keepAgreed(demo.notes, proposal),
      });
      return summary(r);
    },
    /** 번호가 가리키는 자료의 글. 내려받는 파일에는 넣지 않고 앱에서만 본다. */
    async originals(id: string, refs: string[]) {
      const units = toUnits((await find(id)).materials);
      return refs.flatMap((ref) => {
        const unit = units.find((u) => u.originals[ref]);
        return unit ? [{ ref, from: unit.product, text: unit.originals[ref]!.text }] : [];
      });
    },
    /** 내려받거나 화면에 보일 HTML. number가 없으면 만드는 중인 첫 시연이다. */
    async html(id: string, number: number | undefined, withPictures: boolean) {
      const r = await find(id);
      const version = number === undefined ? undefined : r.versions[number - 1];
      if (number !== undefined && !version) throw new DemoError('unknown');
      const demo = await readDemo(
        at(id, version ? 'v' + version.number + '.json' : 'now.json')
      ).catch(() => {
        throw new DemoError('unknown');
      });
      const pictures: Record<string, string[]> = {};
      if (withPictures)
        for (const s of toUnits(r.materials).flatMap((u) => u.screens))
          pictures[s.id] = await Promise.all(
            s.pictures.map(
              async (p) =>
                'data:image/jpeg;base64,' +
                (await readFile(picturePath(await sharpOf(p)))).toString('base64')
            )
          );
      return demoHtml({
        title: r.title,
        label: version ? versionName(version) : '만드는 중',
        making: !version,
        demo: withoutComments(demo),
        products: products(r),
        pictures,
        names: Object.fromEntries(
          toUnits(r.materials).flatMap((u) => u.screens.map((s) => [s.id, s.label]))
        ),
      });
    },
    async close() {
      const all = [...running.values()];
      for (const { stop } of all) stop.abort(Error('restart'));
      await Promise.all(all.map((x) => x.finished));
    },
  };
}
export type Demos = ReturnType<typeof createDemos>;

const texts = z.array(z.string());
const gaps = texts.optional();
const pictures = z.array(pictureName);
const material: z.ZodType<DemoMaterial> = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('text'),
    name: z.string(),
    link: z.string().optional(),
    body: z.string(),
    gaps,
    unused: z.literal(true).optional(),
  }),
  z.object({
    type: z.literal('picture'),
    name: z.string(),
    link: z.string().optional(),
    pictures: pictures.min(1),
    gaps,
  }),
  z.object({
    type: z.literal('plan'),
    name: z.string(),
    gaps,
    specs: z.array(
      z.object({
        group: z.string(),
        title: z.string(),
        policy: z.string(),
        screens: z.array(
          z.object({
            name: z.string(),
            link: z.string().optional(),
            pictures,
            descriptions: z.array(z.object({ title: z.string(), content: z.string() })),
            questions: z.array(
              z.object({
                role: z.string(),
                closed: z.boolean(),
                pin: z.object({ x: z.number(), y: z.number() }).optional(),
                title: z.string(),
                content: z.string(),
                pictures,
                answers: z.array(
                  z.object({ content: z.string(), accepted: z.boolean(), pictures })
                ),
              })
            ),
          })
        ),
      })
    ),
  }),
]);
const command = z.discriminatedUnion('op', [
  z.object({ op: z.literal('list') }),
  z.object({ op: z.literal('view'), id: safeId }),
  z.object({
    op: z.literal('picture'),
    jpeg: z.string(),
    closeups: pictures.optional(),
    sharp: pictureName.optional(),
  }),
  z.object({
    op: z.literal('create'),
    title: z.string().trim().min(1).max(100),
    materials: z.array(material).min(1),
  }),
  z.object({
    op: z.literal('change'),
    id: safeId,
    text: z.string().trim().max(4000),
    base: z.number().int().min(1),
    screen: z.string().optional(),
    adopt: z.string().optional(),
    materials: z.array(material).optional(),
  }),
  z.object({
    op: z.literal('retry'),
    id: safeId,
    answer: z.string().trim().max(1000).optional(),
  }),
  z.object({ op: z.literal('originals'), id: safeId, refs: z.array(z.string()).max(500) }),
  z.object({ op: z.literal('cancel'), id: safeId }),
  z.object({ op: z.literal('keep'), id: safeId, proposal: z.string() }),
]);
export async function runDemoCommand(demos: Demos, body: string): Promise<unknown> {
  const c = command.parse(JSON.parse(body));
  switch (c.op) {
    case 'list':
      return demos.list();
    case 'view':
      return demos.view(c.id);
    case 'picture':
      return demos.picture(c.jpeg, c.closeups, c.sharp);
    case 'create':
      return demos.create(c.title, c.materials);
    case 'change': {
      const { text, base, screen, adopt, materials } = c;
      if (!text && !materials?.length) throw new DemoError('empty');
      return demos.change(c.id, { text, base, screen, adopt, materials });
    }
    case 'retry':
      return demos.retry(c.id, c.answer);
    case 'originals':
      return demos.originals(c.id, c.refs);
    case 'cancel':
      return demos.cancel(c.id);
    case 'keep':
      return demos.keep(c.id, c.proposal);
  }
}
/** 시연 HTML 주소. /<id>/<버전 또는 now>?pictures=1 */
export function readDemoAddress(url: string) {
  const { pathname, searchParams } = new URL(url, 'http://localhost');
  const [, id, which] = pathname.split('/');
  return {
    id: safeId.parse(id),
    number: which === 'now' ? undefined : z.coerce.number().int().min(1).parse(which),
    pictures: searchParams.get('pictures') === '1',
  };
}
/** 화면이 연 시연만 준다. 다른 사이트의 틀이나 다른 컴퓨터에서는 열리지 않는다. */
const localView = (req: IncomingMessage) =>
  req.method === 'GET' &&
  /^(127\.0\.0\.1|localhost):\d+$/.test(req.headers.host ?? '') &&
  req.headers['sec-fetch-site'] === 'same-origin' &&
  ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '');

export function demoStudio(ask: AskAI = runCodex): Plugin {
  return {
    name: 'demo-studio',
    apply: (_, env) => env.command === 'serve' && env.mode === 'mock',
    configureServer(server) {
      const demos = createDemos({
        folder: join(server.config.root, '.studio'),
        ask,
        readTextOf: readText,
        // 원문 없이 단계, 시간, 크기, 결과만 남긴다.
        onLog: (entry) => server.config.logger.info('[demo-studio] ' + JSON.stringify(entry)),
      });
      server.httpServer?.once('close', () => void demos.close());
      const fail = (e: unknown) =>
        e instanceof DemoError
          ? { status: 409, message: e.message }
          : e instanceof z.ZodError || e instanceof SyntaxError
            ? { status: 422, message: '요청의 형식이 올바르지 않습니다.' }
            : { status: 503, message: '시연을 저장하거나 읽지 못했습니다.' };
      server.middlewares.use('/__studio/demos', async (req, res) => {
        const json = (status: number, data: unknown) =>
          res
            .writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
            .end(JSON.stringify(data));
        try {
          if (localView(req)) {
            const { id, number, pictures } = readDemoAddress(req.url ?? '');
            const html = await demos.html(id, number, pictures);
            res
              .writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-store',
                // 주소로 바로 열어도 앱의 권한 없이 돈다.
                'Content-Security-Policy': demoSandbox,
              })
              .end(html);
            return;
          }
          if (!localRequest(req)) {
            res.writeHead(403).end();
            return;
          }
          const body = await readBody(req);
          if (body === undefined) json(413, { message: '한 번에 보낸 자료가 너무 큽니다.' });
          else json(200, await runDemoCommand(demos, body));
        } catch (e) {
          const { status, message } = fail(e);
          json(status, { message });
        }
      });
    },
  };
}
