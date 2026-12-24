import { mkdirSync, rmSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import type { DemoMaterial } from '../src/features/demos/model/materials';
import type { Demo } from '../src/features/demos/model/demo';
import type { Problems } from './demo-check';
import { createDemos, readDemoAddress, runDemoCommand, type AskAI, type Demos } from './demos';

const question = (title: string) => ({
  role: '운영',
  closed: true,
  title,
  content: title,
  pictures: [],
  answers: [{ content: '한다', accepted: true, pictures: [] }],
});
const plan = (group: string): DemoMaterial => ({
  type: 'plan',
  name: group + ' 기획안',
  specs: [
    {
      group,
      title: group,
      policy: '',
      screens: [
        {
          name: '목록',
          pictures: [],
          descriptions: [],
          questions: [question(group + ' 하나'), question(group + ' 둘')],
        },
      ],
    },
  ],
});
const materials = [plan('예약'), plan('정산')];
const note = (
  refs: string[],
  text = refs.join() + ' 정리',
  screens = ['s_' + refs[0]!.slice(0, 1)]
) => ({
  refs,
  screens,
  status: '합의',
  text,
  adds: [] as object[],
  shown: '시연에 있음',
  reason: '',
  replaces: '',
  relation: '새 내용',
  topic: '안건',
  teams: [] as string[],
  talk: '',
});
const priceRule = (code: string) => ({
  name: 'price',
  meaning: '금액',
  refs: ['a1i1q1'],
  quote: '예약 하나',
  code,
  examples: [{ args: '[10]', expected: '10' }],
});
const items = [{ kind: '버튼', text: '저장', value: '', sample: false, rows: [] }];
const page = (id: string, body = '') =>
  `Demo.screen('${id}',(el)=>{el.innerHTML='<button>저장</button>';${body}})`;
const noPlan = {
  summary: '바꿈',
  question: '',
  rules: [],
  columns: [],
  rows: [],
  notes: [],
  screens: [],
  tasks: [],
};

/** 무엇을 물었는지 지시문의 첫머리로 가려 답한다. */
type Kind =
  | 'items'
  | 'menu'
  | 'base'
  | 'rest'
  | 'part'
  | 'notes'
  | 'fix'
  | 'plan'
  | 'edit'
  | 'rules';
const kindOf = (prompt: string): Kind =>
  /^첨부한 시안/.test(prompt)
    ? 'items'
    : /^자료를 시연의/.test(prompt)
      ? 'menu'
      : /^여러 사람이/.test(prompt)
        ? 'base'
        : /^(업무 시연의 공통|표의 행을|화면들이 함께)/.test(prompt)
          ? 'rest'
          : /^업무 시연 중/.test(prompt)
            ? 'part'
            : /^아래 번호의/.test(prompt)
              ? 'notes'
              : /문제가 나온다/.test(prompt.slice(0, 40))
                ? 'fix'
                : /할 일에 필요한/.test(prompt.slice(0, 60))
                  ? 'edit'
                  : /^공통 규칙이/.test(prompt)
                    ? 'rules'
                    : 'plan';
let folder: string;
let demos: Demos;
let asked: { kind: Kind; prompt: string }[];
let answers: Partial<Record<Kind, (prompt: string) => unknown>>;
let check: (demo: Demo, source: string) => Problems;
let unsure: string[];
const unitOf = (prompt: string) => prompt.match(/### 묶음 (\w)1 /)![1]!;
/** 정리해 달라고 물은 번호. */
const numbers = (prompt: string) => prompt.match(/번호: (.+)/)![1]!.split(', ');
/** 공통 자료는 여러 물음으로 나눠 묻는다. 검사는 base 하나로 정하고, 물음마다 그 부분을 답한다. */
const baseParts = (prompt: string) => {
  const { css, rules, tables } = (answers.base ?? normal.base)(prompt) as Demo['base'];
  if (prompt.startsWith('업무 시연의 공통')) return { css };
  if (prompt.startsWith('화면들이 함께')) return { rules };
  if (prompt.startsWith('표의 행을')) return { tables };
  return {
    tables: tables.map((t) => ({ ...t, rows: t.rows.map(([id]) => ({ id, from: [] })) })),
  };
};
const normal: Record<Kind, (prompt: string) => unknown> = {
  items: () => ({ items }),
  menu: (p) => ({
    screens: [...p.matchAll(/### 묶음 (\w)1 /g)].map(([, u]) => ({
      id: 's_' + u,
      unit: u + '1',
      menu: '업무',
      title: '목록',
      from: [u + '1i1'],
    })),
  }),
  base: () => ({
    css: '',
    rules: [priceRule('(db,x)=>x')],
    tables: [{ name: 'rows', note: '', columns: [{ name: 'id', values: '' }], rows: [['r1']] }],
  }),
  notes: (p) => ({ notes: numbers(p).map((ref) => note([ref])) }),
  part: (p) => {
    const u = unitOf(p);
    const due = [...p.matchAll(/"id":"(n\d+)"/g)].map((m) => m[1]!);
    return {
      script: page('s_' + u),
      shown: due.map((id) => ({ note: id, screens: ['s_' + u], reason: '' })),
    };
  },
  fix: () => ({ edits: [] }),
  edit: () => ({ edits: [{ old: '저장', new: '확정' }] }),
  rules: () => ({ rules: [] }),
  rest: baseParts,
  plan: () => noPlan,
};
const ask: AskAI = async (schema, prompt, _pictures, signal) => {
  const kind = kindOf(prompt);
  asked.push({ kind, prompt });
  await new Promise((done) => setTimeout(done, 1));
  signal.throwIfAborted();
  const answer = kind === 'base' ? baseParts : (answers[kind] ?? normal[kind]);
  const parsed = schema.safeParse(answer(prompt));
  if (!parsed.success) throw Error('invalid');
  return parsed.data as z.infer<typeof schema>;
};
const open = () =>
  createDemos({
    folder,
    ask,
    check: async (demo, _signal, source) => ({ problems: check(demo, source), unsure }),
  });
const settled = async (id: string) => {
  for (;;) {
    const view = await demos.view(id);
    if (view.work?.state !== 'running') return view;
    await new Promise((done) => setTimeout(done, 5));
  }
};
const make = async (from = materials) => settled((await demos.create('시연', from)).id);
const count = (kind: Kind) => asked.filter((x) => x.kind === kind).length;
const html = (id: string, n: number) => demos.html(id, n, false);

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'demos-'));
  asked = [];
  answers = {};
  check = () => ({});
  unsure = [];
  demos = open();
});
afterEach(async () => {
  await demos.close();
  await rm(folder, { recursive: true, force: true });
});

describe('만들기', () => {
  it('한 번 등록하면 멈추지 않고 정리본과 시연까지 만들고, 원본과 연결된 수를 남긴다', async () => {
    const view = await make();
    expect(view.work).toMatchObject({ state: 'done' });
    expect(view.versions).toMatchObject([
      { number: 1, round: 1, counts: { refs: 4, linked: 4, screens: 2, placed: 2, problems: 0 } },
    ]);
    expect(await html(view.id, 1)).toContain('1차 시연 v1');
  });
  it('정리글이 빠뜨린 번호만 다시 묻고, 그래도 없으면 연결된 수에 드러난다', async () => {
    // 첫 답은 첫 번호만 다루고, 다시 물으면 a만 답한다.
    answers.notes = (p) => ({
      notes: numbers(p).length > 1 || unitOf(p) === 'a' ? [note([numbers(p)[0]!])] : [],
    });
    const view = await make();
    const again = asked.filter((x) => x.kind === 'notes' && numbers(x.prompt).length === 1);
    expect(again.map((x) => numbers(x.prompt)[0]).sort()).toEqual(['a1i1q2', 'b1i1q2']);
    expect(view.versions[0]!.counts).toMatchObject({ refs: 4, linked: 3 });
  });
  it('여러 메뉴에 걸친 합의는 적힌 화면을 맡은 모든 묶음에 전달하고, 넣지 않은 화면을 드러낸다', async () => {
    answers.notes = (p) => ({
      notes: numbers(p).map((ref) =>
        ref === 'a1i1q1' ? note([ref], '모든 페이지에 맨 위 버튼', ['s_a', 's_b']) : note([ref])
      ),
    });
    let made: Demo | undefined;
    check = (demo) => ((made = demo), {});
    await make();
    const parts = asked.filter((x) => x.kind === 'part').map((x) => x.prompt);
    expect(parts).toHaveLength(2);
    expect(parts.every((x) => x.includes('모든 페이지에 맨 위 버튼'))).toBe(true);
    expect(made!.notes[0]).toMatchObject({ shown: '시연에 있음', reason: '' });

    answers.part = (p) => ({
      ...(normal.part(p) as object),
      ...(unitOf(p) === 'b' && { shown: [] }),
    });
    await make();
    expect(made!.notes[0]).toMatchObject({ shown: '일부만', reason: '들어가지 않은 화면: 목록' });
  });
  it('문법이 틀린 코드는 실행하지 않고 고친 뒤 눌러 본다', async () => {
    answers.part = (p) => ({
      shown: [],
      script: page('s_' + unitOf(p)) + (unitOf(p) === 'a' ? '(((' : ''),
    });
    answers.fix = () => ({ edits: [{ old: '(((', new: '' }] });
    const pressed: string[][] = [];
    check = (demo) => {
      pressed.push(Object.keys(demo.scripts));
      return {};
    };
    const view = await make();
    expect(pressed).toEqual([['b1'], ['a1', 'b1']]);
    expect(view.problems).toEqual([]);
  });
  it('두 번 고쳐도 남은 문제는 숨기지 않고 버전에 남긴다', async () => {
    check = () => ({ a1: ['s_a: 오류'] });
    const view = await make();
    expect(count('fix')).toBe(2);
    expect(view.problems).toEqual(['a1 s_a: 오류']);
    expect(view.versions[0]!.counts.problems).toBe(1);
  });
  it('확인하지 못한 것은 고치지 않고 버전에 따로 남긴다', async () => {
    unsure = ['업무 > 목록: 시안과 맞춰 보지 못함'];
    const view = await make();
    expect(count('fix')).toBe(0);
    expect(view.problems).toEqual([]);
    expect(view.unsure).toEqual(unsure);
    expect(view.versions[0]!.counts).toMatchObject({ problems: 0, unsure: 1 });
    expect(await html(view.id, 1)).toContain(unsure[0]);
  });
  it('공통 규칙이 계산 예와 다르면 규칙을 고친다', async () => {
    check = (demo): Problems =>
      demo.base.rules[0]!.code.includes('+1') ? {} : { rules: ['price[10] 결과 9'] };
    answers.rules = () => ({ rules: [priceRule('(db,x)=>x+1')] });
    const view = await make();
    expect(view.problems).toEqual([]);
    expect(count('fix')).toBe(0);
    expect(await html(view.id, 1)).toContain('x+1');
  });
});

describe('자료에 있는 것만', () => {
  /** 실제 그림을 저장하고 그 그림을 쓰는 기획안. */
  const drawn = async (group: string, mark: number): Promise<DemoMaterial> => {
    const { name } = await demos.picture(Buffer.from([0xff, 0xd8, mark]).toString('base64'));
    const p = plan(group) as Extract<DemoMaterial, { type: 'plan' }>;
    p.specs[0]!.screens[0]!.pictures = [name];
    return p;
  };
  const prompts = (kind: Kind) => asked.filter((x) => x.kind === kind).map((x) => x.prompt);
  it('시안의 항목을 읽은 뒤에 공통 자료를 정하고, 그 항목을 번호와 함께 화면 만들기에 준다', async () => {
    answers.items = () => ({
      items: [{ kind: '입력칸', text: '반납 메모', value: '', sample: false, rows: [] }],
    });
    let made: Demo | undefined;
    check = (demo) => ((made = demo), {});
    await make([await drawn('대출', 1)]);
    const order = asked.map((x) => x.kind);
    expect(order.indexOf('items')).toBeLessThan(order.indexOf('base'));
    expect(prompts('base')[0]).toContain('a1i1.1 입력칸 반납 메모');
    expect(prompts('part')[0]).toContain('a1i1.1 입력칸 반납 메모');
    expect(made!.items.a1i1).toEqual([
      { id: 'a1i1.1', kind: '입력칸', text: '반납 메모', value: '', sample: false, rows: [] },
    ]);
  });
  /** 회원 표. 시안에는 한서점만 있다. */
  const members =
    (...names: string[]) =>
    () => ({
      css: '',
      rules: [],
      tables: [
        {
          name: 'members',
          note: '',
          columns: ['id', 'name'].map((name) => ({ name, values: '' })),
          rows: names.map((name, i) => ['m' + i, name]),
        },
      ],
    });
  const shop = { kind: '표의 열', text: '회원', value: '한서점', sample: false, rows: ['한서점'] };
  it('AI가 지어낸 값은 화면을 만들기 전에 비우고, 비운 것을 알린다', async () => {
    answers.items = () => ({ items: [shop] });
    answers.base = members('한서점', '새빛책방');
    let made: Demo | undefined;
    check = (demo) => ((made = demo), {});
    const view = await make([await drawn('대출', 1)]);
    expect(prompts('base')[0]).toContain('(행: 한서점)');
    expect(made!.base.tables[0]!.rows).toEqual([
      ['m0', '한서점'],
      ['m1', ''],
    ]);
    expect(prompts('part')[0]).not.toContain('새빛책방');
    expect(view.unsure.join()).toContain('새빛책방');
  });
  it('공통 자료의 값을 채우지 못한 행도 번호는 남긴다', async () => {
    answers.items = () => ({ items: [shop] });
    answers.base = members('한서점', '한서점');
    answers.rest = (p) =>
      p.startsWith('표의 행을')
        ? {
            tables: [
              {
                name: 'members',
                rows: [
                  ['m0', '한서점'],
                  ['m9', '한서점'],
                ],
              },
            ],
          }
        : normal.rest(p);
    let made: Demo | undefined;
    check = (demo) => ((made = demo), {});
    await make([await drawn('대출', 1)]);
    expect(made!.base.tables[0]!.rows).toEqual([
      ['m0', '한서점'],
      ['m1', ''],
    ]);
  });
  it('시안의 값이 안 보이면 처음 만들 때는 고치고, 요청으로 고친 화면에서는 막지 않고 알린다', async () => {
    const gone = 's_a a1i1: 시안의 값이 보이지 않음: 한서점';
    check = () => ({ a1: [gone] });
    const view = await make([await drawn('대출', 1)]);
    expect(count('fix')).toBe(2);
    expect(view.problems).toEqual(['a1 ' + gone]);

    check = () => ({});
    const { id } = await make([await drawn('반납', 2)]);
    check = () => ({ a1: [gone] });
    answers.plan = () => ({
      ...noPlan,
      tasks: [{ unit: 'a1', what: '숨긴다', notes: [], refs: [] }],
    });
    await demos.change(id, { text: '예정만 보이게', base: 1 });
    const after = await settled(id);
    expect(after.work?.state).toBe('done');
    expect(after.problems).toEqual([]);
    expect(after.unsure).toContain(gone);
  });
  it('다음 회차 시안의 행은 더하되, 자료에 없는 값은 비우고 있던 행은 바꾸지 않는다', async () => {
    answers.items = () => ({ items: [shop] });
    answers.base = members('한서점');
    const { id } = await make([await drawn('대출', 1)]);
    const row = (...cells: [string, string][]) => ({
      table: 'members',
      cells: cells.map(([column, value]) => ({ column, value })),
    });
    answers.items = () => ({ items: [{ ...shop, value: '윤책방', rows: ['윤책방'] }] });
    answers.plan = () => ({
      ...noPlan,
      rows: [
        row(['id', 'm1'], ['name', '윤책방']),
        row(['id', 'm2'], ['name', '새빛책방']),
        row(['id', 'm0'], ['name', '윤책방']),
      ],
    });
    let made: Demo | undefined;
    check = (demo) => ((made = demo), {});
    await demos.change(id, { text: '', base: 1, materials: [await drawn('회원', 2)] });
    expect((await settled(id)).work?.state).toBe('done');
    expect(made!.base.tables[0]!.rows).toEqual([
      ['m0', '한서점'],
      ['m1', '윤책방'],
      ['m2', ''],
    ]);
  });
  it('시안의 이름에 뜻이 없어도 읽은 제목으로 메뉴를 정하게 한다', async () => {
    answers.items = () => ({
      items: [{ kind: '제목', text: '반납 처리', value: '', sample: false, rows: [] }],
    });
    await make([await drawn('대출', 1)]);
    expect(prompts('menu')[0]).toContain('반납 처리');
  });
  it('같은 그림은 한 번만 읽는다', async () => {
    await make([await drawn('대출', 1), await drawn('반납', 1), await drawn('회원', 2)]);
    expect(count('items')).toBe(2);
  });
  it('이미 읽은 그림은 다른 시연을 만들 때도, 앱을 다시 켠 뒤에도 다시 읽지 않는다', async () => {
    await make([await drawn('대출', 1)]);
    demos = open();
    const view = await make([await drawn('다른 자료의 대출', 1), await drawn('회원', 2)]);
    expect(view.work?.state).toBe('done');
    expect(count('items')).toBe(2);
    // 읽은 항목 말고는 나눠 쓰지 않는다.
    expect(count('menu')).toBe(2);
  });
  it('아무것도 읽지 못한 답은 다른 시연과 나눠 쓰지 않는다', async () => {
    answers.items = () => ({ items: [] });
    await make([await drawn('대출', 1)]);
    answers = {};
    await make([await drawn('반납', 1)]);
    expect(count('items')).toBe(2);
  });
  it('자료에 없는 글을 근거로 댄 규칙은 화면에 주지 않는다', async () => {
    answers.base = () => ({
      ...(normal.base('') as object),
      rules: [
        { ...priceRule('(db,x)=>x'), name: 'stated' },
        { ...priceRule('(db,x)=>x'), name: 'guessed', quote: '연체하면 두 배로 받는다' },
      ],
    });
    await make();
    expect(prompts('part')[0]).toContain('Demo.rules.stated');
    expect(prompts('part').join()).not.toContain('Demo.rules.guessed');
  });
  const adding = (over: object) => (p: string) => ({
    notes: numbers(p).map((ref) => ({
      ...note([ref]),
      adds: [
        {
          kind: '버튼',
          text: '연장',
          places: ['s_a'],
          replaces: '',
          uses: [],
          quote: '예약 하나',
          ...over,
        },
      ],
    })),
  });
  it('글이 직접 말한 항목만 화면에 더하고, 말하지 않은 항목은 정리본에 이유를 남긴다', async () => {
    let made: Demo | undefined;
    check = (demo) => ((made = demo), {});
    answers.notes = adding({});
    await make([await drawn('예약', 1)]);
    expect(prompts('part')[0]).toContain('n1.1 버튼 연장');
    asked = [];
    answers.notes = adding({ quote: '연장 버튼을 둔다' });
    const { id } = await make([await drawn('예약', 1)]);
    expect(prompts('part')[0]).not.toContain('버튼 연장');
    expect(made!.notes[0]!.adds).toEqual([]);
    expect(made!.notes[0]!.lost).toEqual(['연장']);
    expect(await html(id, 1)).toContain('자료에서 찾지 못해 넣지 않음');
  });
  it('시안도 화면을 말하는 글도 없는 자료에는 화면을 만들지 않고 정리본에만 남긴다', async () => {
    answers.menu = (p) => ({
      screens: (normal.menu(p) as { screens: { unit: string }[] }).screens.filter(
        (s) => s.unit !== 'c1'
      ),
    });
    const view = await make([
      ...materials,
      { type: 'text', name: '정책', body: '개인정보는 1년 뒤 지운다' },
    ]);
    expect(count('part')).toBe(2);
    expect(view.versions[0]!.counts).toMatchObject({ refs: 5, linked: 5 });
    expect(await html(view.id, 1)).toContain('cp1 정리');
  });
  it('검사에 자료의 모든 글을 함께 준다', async () => {
    let given = '';
    check = (_, source) => ((given = source), {});
    await make();
    expect(given).toContain('예약 하나');
    expect(given).toContain('정산 둘');
  });
});

describe('실패와 이어하기', () => {
  it('묶음 하나가 실패해도 끝난 답은 두고, 이어 하면 실패한 것만 다시 묻는다', async () => {
    answers.part = (p) => {
      if (unitOf(p) === 'b') throw Error('quota');
      return normal.part(p);
    };
    const stopped = await make();
    expect(stopped.work).toMatchObject({
      state: 'stopped',
      problem: expect.stringContaining('사용 한도'),
    });
    expect(stopped.versions).toEqual([]);
    asked = [];
    answers = {};
    await demos.retry(stopped.id);
    expect((await settled(stopped.id)).versions).toHaveLength(1);
    expect(asked.map((x) => x.kind)).toEqual(['part']);
  });
  it('서버가 꺼지면 멈춘 작업으로 보이고, 다시 켜서 이어 할 수 있다', async () => {
    const slow = new Promise(() => {});
    answers.part = () => slow;
    const { id } = await demos.create('시연', materials);
    while (count('part') < 2) await new Promise((done) => setTimeout(done, 2));
    // 끝내지 못하고 꺼진 서버. 새 서버는 저장된 것만 본다.
    const old = demos;
    demos = open();
    expect((await demos.view(id)).work).toMatchObject({ state: 'stopped' });
    answers = {};
    await demos.retry(id);
    expect((await settled(id)).versions).toHaveLength(1);
    expect(count('base')).toBe(1);
    void old;
  });
  it('형식이 틀린 답은 한 번만 더 묻는다', async () => {
    answers.menu = () => ({});
    const view = await make();
    expect(count('menu')).toBe(2);
    expect(view.work).toMatchObject({ state: 'stopped' });
  });
});

describe('수정 요청', () => {
  const change = (id: string, over: object = {}) =>
    demos.change(id, { text: '금액을 바꿔 주세요', base: 1, ...over });
  it('공통 규칙만 바꾸면 화면 코드는 다시 쓰지 않고 새 버전이 된다', async () => {
    const { id } = await make();
    asked = [];
    answers.plan = () => ({
      ...noPlan,
      rules: [priceRule('(db,x)=>x*2')],
      notes: [{ ...note(['a1i1q1'], '두 배로 한다'), replaces: 'n1' }],
    });
    await change(id);
    const view = await settled(id);
    expect(asked.map((x) => x.kind)).toEqual(['plan']);
    expect(view.versions[1]).toMatchObject({
      number: 2,
      round: 1,
      changed: ['공통 규칙 · 금액', '정리글 · 두 배로 한다'],
    });
    expect(await html(id, 2)).toContain('x*2');
    expect(await html(id, 1)).not.toContain('x*2');
  });
  it('관련된 묶음의 코드만 바꾸고 나머지는 글자 하나 바뀌지 않는다', async () => {
    const { id } = await make();
    answers.plan = () => ({
      ...noPlan,
      tasks: [{ unit: 'b1', what: '단추 이름', notes: [], refs: [] }],
    });
    let after: Demo | undefined;
    check = (demo) => ((after = demo), {});
    await change(id);
    await settled(id);
    expect(after!.scripts).toEqual({ a1: page('s_a'), b1: page('s_b').replace('저장', '확정') });
  });
  it('고칠 곳을 못 찾거나 새 문제가 생기면 이전 버전을 그대로 둔다', async () => {
    const { id } = await make();
    answers.plan = () => ({
      ...noPlan,
      tasks: [{ unit: 'b1', what: '단추 이름', notes: [], refs: [] }],
    });
    answers.edit = () => ({ edits: [{ old: '없는 글', new: 'x' }] });
    await change(id);
    expect(await settled(id)).toMatchObject({
      versions: [{ number: 1 }],
      work: { state: 'stopped', problem: expect.stringContaining('바꾸지 않았습니다') },
    });
    answers.edit = normal.edit;
    check = (demo): Problems => (demo.scripts.b1!.includes('확정') ? { b1: ['s_b: 오류'] } : {});
    await change(id, { text: '다른 요청' });
    expect(await settled(id)).toMatchObject({
      versions: [{ number: 1 }],
      work: { problem: expect.stringContaining('새 문제') },
    });
  });
  it('쓸 수 없던 답은 이어 할 때 다시 묻는다', async () => {
    const { id } = await make();
    answers.plan = () => ({
      ...noPlan,
      tasks: [{ unit: 'b1', what: '단추 이름', notes: [], refs: [] }],
    });
    answers.edit = () => ({ edits: [{ old: '없는 글', new: 'x' }] });
    await change(id);
    await settled(id);
    answers.edit = normal.edit;
    await demos.retry(id);
    expect((await settled(id)).versions).toHaveLength(2);
  });
  it('바뀐 것이 하나도 없으면 완료라고 하지 않는다', async () => {
    const { id } = await make();
    await change(id);
    expect(await settled(id)).toMatchObject({
      versions: [{ number: 1 }],
      work: { state: 'stopped', problem: expect.stringContaining('바뀐 것이 없') },
    });
  });
  it('정리글만 바꾸는 요청은 받되, 화면에 반영됐다고 말하지 않는다', async () => {
    const { id } = await make();
    let after: Demo | undefined;
    check = (demo) => ((after = demo), {});
    answers.plan = () => ({
      ...noPlan,
      notes: [{ ...note(['a1i1q1'], '고친 글'), replaces: 'n1' }],
    });
    await change(id);
    expect((await settled(id)).versions).toHaveLength(2);
    expect(after!.notes[0]).toMatchObject({ text: '고친 글', shown: '일부만' });
  });
  it('항목을 읽기 전에 만든 버전은 고칠 수 있고, 목록이 없다는 이유로 있던 항목을 빼게 하지 않는다', async () => {
    const { id } = await make();
    const path = join(folder, 'demos', id, 'v1.json');
    const old = JSON.parse(await readFile(path, 'utf8')) as Partial<Demo>;
    delete old.items;
    delete old.unsure;
    await writeFile(path, JSON.stringify(old));
    answers.plan = () => ({
      ...noPlan,
      tasks: [{ unit: 'b1', what: '단추 이름', notes: [], refs: [] }],
    });
    await change(id);
    expect((await settled(id)).versions).toHaveLength(2);
    expect(asked.find((x) => x.kind === 'edit')!.prompt).toContain('항목 목록이 없다');
  });
  it('무엇을 바꿀지 모르면 추측하지 않고 묻는다', async () => {
    const { id } = await make();
    answers.plan = () => ({ ...noPlan, question: '얼마로 바꿀까요?' });
    await change(id);
    expect((await settled(id)).work?.problem).toBe('확인이 필요합니다: 얼마로 바꿀까요?');
  });
  it('옛 버전에서 보낸 요청과 동시에 보낸 요청은 받지 않는다', async () => {
    const { id } = await make();
    await expect(change(id, { base: 2 })).rejects.toThrow('새 버전');
    const both = await Promise.allSettled([change(id), change(id)]);
    expect(both.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
    await settled(id);
  });
});

describe('다음 회차', () => {
  it('새 자료는 합의한 내용을 덮지 않고 다른 내용으로 보이며, 고르기 전까지 유지한다', async () => {
    const { id } = await make();
    answers.plan = () => ({
      ...noPlan,
      rules: [priceRule('(db,x)=>0')],
      notes: [{ ...note(['c1i1q1', 'c1i1q2'], '무료로 한다'), replaces: 'n1' }],
      screens: [{ id: 's_c', unit: 'c1', menu: '업무', title: '환불', from: ['c1i1'] }],
    });
    await demos.change(id, { text: '', base: 1, materials: [plan('환불')] });
    const view = await settled(id);
    expect(view.versions[1]).toMatchObject({
      number: 2,
      round: 2,
      counts: { refs: 6, linked: 6, screens: 3, placed: 3 },
    });
    expect(view.proposals).toMatchObject([
      { note: 'n1', text: 'a1i1q1 정리', proposal: '무료로 한다', round: 2 },
    ]);
    const made = await html(id, 2);
    expect(made).toContain('2차 시연 v2');
    expect(made).not.toContain('(db,x)=&gt;0');
    expect(made).not.toContain('(db,x)=>0');
    await demos.keep(id, view.proposals[0]!.id);
    expect((await demos.view(id)).proposals).toEqual([]);
  });
});

describe('회차 저장', () => {
  const round = (id: string) => demos.change(id, { text: '', base: 1, materials: [plan('환불')] });
  it('보류한 내용에서 나온 화면 고치기는 하지 않는다', async () => {
    const { id } = await make();
    answers.plan = () => ({
      ...noPlan,
      notes: [{ ...note(['c1i1q1', 'c1i1q2'], '저장을 없앤다'), replaces: 'n1' }],
      tasks: [{ unit: 'a1', what: '저장 버튼 없애기', notes: ['n1'], refs: [] }],
    });
    await round(id);
    const view = await settled(id);
    expect(view.proposals).toHaveLength(1);
    expect(count('edit')).toBe(0);
  });
  it('버전을 저장하지 못하면 자료도 더하지 않아, 이어 해도 한 번만 들어간다', async () => {
    const { id } = await make();
    const block = join(folder, 'demos', id, 'v2.json');
    await mkdir(block);
    await round(id);
    const stopped = await settled(id);
    expect(stopped.work?.state).toBe('stopped');
    expect(stopped.materials).toHaveLength(2);
    await rm(block, { recursive: true });
    await demos.retry(id);
    const view = await settled(id);
    expect(view.versions).toHaveLength(2);
    expect(view.materials).toHaveLength(3);
  });
});

/** 이미 합의한 것은 개발자가 고르기 전에는 어떤 길로도 바뀌지 않아야 한다. */
describe('정리본', () => {
  const secret = '원문에만 있는 말을 그대로 적은 문장';
  const spoken = (): DemoMaterial => {
    const m = plan('예약') as Extract<DemoMaterial, { type: 'plan' }>;
    m.specs[0]!.screens[0]!.questions[0]!.answers[0]!.content = secret;
    return m;
  };
  it('팀은 질문에 적힌 역할과 글에 있는 이름만 쓰고, 지어낸 팀은 뺀다', async () => {
    let made: Demo | undefined;
    check = (demo) => ((made = demo), {});
    answers.notes = (p) => ({
      notes: numbers(p).map((r) => ({ ...note([r]), teams: ['마케팅팀', '없는팀'] })),
    });
    await make([plan('예약'), { type: 'text', name: '회의', body: '마케팅팀이 쿠폰을 요청했다' }]);
    const teams = (ref: string) => made!.notes.find((n) => n.refs.includes(ref))!.teams;
    expect(teams('a1i1q1')).toEqual(['운영']);
    expect(teams('bp1')).toEqual(['마케팅팀']);
  });
  it('내려받는 파일에는 원문이 없고, 앱에서만 번호로 원문을 본다', async () => {
    answers.notes = (p) => ({
      notes: numbers(p).map((r) => ({
        ...note([r]),
        adds:
          r === 'a1i1q1'
            ? [
                {
                  kind: '버튼',
                  text: '확정',
                  places: ['s_a'],
                  replaces: '',
                  uses: [],
                  quote: secret,
                },
              ]
            : [],
      })),
    });
    const { id } = await make([spoken()]);
    expect(await readFile(join(folder, 'demos', id, 'v1.json'), 'utf8')).toContain(secret);
    expect(await html(id, 1)).not.toContain(secret);
    const got = await runDemoCommand(
      demos,
      JSON.stringify({ op: 'originals', id, refs: ['a1i1q1', '없는번호'] })
    );
    expect(got).toMatchObject([{ ref: 'a1i1q1', from: '예약 기획안' }]);
    expect((got as { text: string }[])[0]!.text).toContain(secret);
  });
  it('AI가 오간 이야기나 코드 설명에 옮겨 적은 원문도 파일에 넣지 않는다', async () => {
    answers.notes = (p) => ({
      notes: numbers(p).map((r) => ({
        ...note([r]),
        talk: `의견이 갈렸다. ${secret}. 한 번 더 봤다.`,
      })),
    });
    answers.part = (p) => ({
      ...(normal.part(p) as object),
      script: `// 근거: ${secret}\n${page('s_' + unitOf(p), `/* ${secret} */const url='https://example.com'`)}`,
    });
    const { id } = await make([spoken()]);
    const file = await html(id, 1);
    expect(file).not.toContain(secret);
    expect(file).toContain('의견이 갈렸다. 한 번 더 봤다.');
    expect(file).toContain('https://example.com');
  });
  it('시연을 다 만들기 전에 정리본부터 볼 수 있고, 아직 만들지 않은 것을 빠졌다고 하지 않는다', async () => {
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    demos = createDemos({
      folder,
      ask: async (schema, prompt, pictures, signal) => {
        if (kindOf(prompt) === 'base') await held;
        return ask(schema, prompt, pictures, signal);
      },
      check: async () => ({ problems: {}, unsure: [] }),
    });
    const { id } = await demos.create('시연', materials);
    while (!(await demos.view(id)).work?.ready) await new Promise((done) => setTimeout(done, 5));
    const early = await demos.html(id, undefined, false);
    expect(early).toContain('a1i1q1 정리');
    expect(early).toContain('"making":true');
    release();
    expect((await settled(id)).work?.state).toBe('done');
    expect(await html(id, 1)).toContain('"making":false');
  });
  it('화면을 말하지 않은 자료는 공통 자료와 화면을 묻지 않고 정리본으로 끝난다', async () => {
    answers.menu = () => ({ screens: [] });
    const view = await make([{ type: 'text', name: '회의', body: '환불은 7일 안에 한다' }]);
    expect(view).toMatchObject({
      work: { state: 'done' },
      versions: [{ counts: { refs: 1, linked: 1, problems: 0 } }],
    });
    expect(asked.map((x) => x.kind).sort()).toEqual(['menu', 'notes']);
    expect(await html(view.id, 1)).toContain('bp1'.replace('b', 'a') + ' 정리');
  });
});

describe('회차가 바꾸지 못하는 합의', () => {
  const memo = (body: string): DemoMaterial => ({ type: 'text', name: '회차 요약', body });
  const next = async (id: string, base: number, body: string) => {
    await demos.change(id, { text: '', base, materials: [memo(body)] });
    return settled(id);
  };
  const refOf = (p: string) => p.match(/새 자료:\n### 묶음 (\w)1/)![1]! + 'p1';
  const changes = (text: string, over: object = {}) => ({
    ...note(['a1i1q1'], text),
    replaces: 'n1',
    relation: '바꿈',
    ...over,
  });
  it('답하지 않은 제안은 다음 회차가 와도 남고, 하나만 골라 거절할 수 있다', async () => {
    const { id } = await make();
    answers.plan = (p) => ({
      ...noPlan,
      notes: [changes(refOf(p) === 'cp1' ? '무료로 한다' : '반값으로 한다', { refs: [refOf(p)] })],
    });
    await next(id, 1, '무료');
    const view = await next(id, 2, '반값');
    expect(view.proposals.map((x) => [x.round, x.proposal])).toEqual([
      [2, '무료로 한다'],
      [3, '반값으로 한다'],
    ]);
    expect(view.versions.at(-1)!.counts).toMatchObject({ refs: 6, linked: 6 });
    await demos.keep(id, view.proposals[0]!.id);
    expect((await demos.view(id)).proposals.map((x) => x.proposal)).toEqual(['반값으로 한다']);
    // 남은 것을 받아들이면 그 근거까지 합의에 이어진다.
    answers.plan = () => ({ ...noPlan, notes: [changes('반값으로 한다', { refs: ['a1i1q1'] })] });
    let after: Demo | undefined;
    check = (demo) => ((after = demo), {});
    const left = (await demos.view(id)).proposals[0]!;
    await demos.change(id, { text: '바꿔 주세요', base: 3, adopt: left.id });
    expect((await settled(id)).proposals).toEqual([]);
    expect(after!.notes[0]).toMatchObject({ text: '반값으로 한다' });
    expect(after!.notes[0]!.refs).toEqual(expect.arrayContaining(['a1i1q1', 'cp1', 'dp1']));
  });
  it.each([
    ['할 일에 근거를 적지 않음', { notes: [], refs: [] }],
    ['할 일에 새 자료 번호만 적음', { notes: [], refs: ['cp1'] }],
    ['할 일에 다른 정리글만 적음', { notes: ['n2'], refs: [] }],
    ['할 일에 없는 번호를 적음', { notes: [], refs: ['zz9'] }],
  ])('보류한 내용에서 나온 화면 고치기를 막는다: %s', async (_, from) => {
    const { id } = await make();
    answers.plan = () => ({
      ...noPlan,
      notes: [changes('저장을 없앤다', { refs: ['cp1'] })],
      tasks: [{ unit: 'a1', what: '저장 버튼 없애기', ...from }],
    });
    expect((await next(id, 1, '저장을 없앤다')).proposals).toHaveLength(1);
    expect(count('edit')).toBe(0);
  });
  it('보류한 내용과 무관한 새 내용과 규칙은 그대로 반영한다', async () => {
    const { id } = await make();
    answers.plan = () => ({
      ...noPlan,
      rules: [
        { ...priceRule('(db,x)=>x*3'), name: 'extra', refs: ['cp2'], quote: '메모를 둔다' },
        { ...priceRule('(db,x)=>0'), name: 'free', refs: ['cp1'], quote: '무료로 한다' },
      ],
      notes: [changes('무료로 한다', { refs: ['cp1'] }), note(['cp2'], '메모를 둔다', ['s_a'])],
      tasks: [{ unit: 'a1', what: '메모 두기', notes: [], refs: ['cp2'] }],
    });
    const view = await next(id, 1, '무료로 한다\n\n메모를 둔다');
    expect(view.proposals).toHaveLength(1);
    expect(count('edit')).toBe(1);
    const made = await html(id, 2);
    expect(made).toContain('x*3');
    expect(made).not.toMatch(/Demo\.rule\(\\?"free/);
  });
  it('어느 합의인지 적지 않으면 같은 화면의 합의가 하나일 때만 붙이고, 여럿이면 고르지 않는다', async () => {
    const only = (left: string) => (p: string) => ({
      notes: numbers(p).map((r) =>
        note([r], undefined, r === 'a1i1q1' || r === left ? ['s_a'] : [])
      ),
    });
    answers.plan = () => ({
      ...noPlan,
      rules: [priceRule('(db,x)=>0')],
      notes: [changes('무료로 한다', { refs: ['cp1'], replaces: '' })],
      tasks: [{ unit: 'a1', what: '금액 지우기', notes: [], refs: ['cp1'] }],
    });
    for (const [left, proposals] of [
      ['', 1],
      ['a1i1q2', 0],
    ] as const) {
      answers.notes = only(left);
      const { id } = await make();
      const view = await next(id, 1, '무료로 한다');
      expect(view.proposals).toHaveLength(proposals);
      expect(count('edit')).toBe(0);
      expect(await html(id, 2)).not.toContain('(db,x)=>0');
    }
  });
  it('바꿀 합의를 찾지 못한 내용은 미확정으로 두고 화면과 규칙에 넣지 않는다', async () => {
    const { id } = await make();
    let after: Demo | undefined;
    check = (demo) => ((after = demo), {});
    answers.plan = () => ({
      ...noPlan,
      rules: [{ ...priceRule('(db,x)=>0'), name: 'free', refs: ['cp1'], quote: '무료로 한다' }],
      notes: [changes('무료로 한다', { refs: ['cp1'], replaces: '', screens: [] })],
      tasks: [{ unit: 'a1', what: '금액 지우기', notes: [], refs: ['cp1'] }],
    });
    const view = await next(id, 1, '무료로 한다');
    expect(view.versions).toHaveLength(2);
    expect(after!.notes.at(-1)).toMatchObject({ text: '무료로 한다', status: '미확정' });
    expect(view.unsure.join()).toContain('찾지 못했습니다');
    expect(after!.base.rules.map((r) => r.name)).toEqual(['price']);
    expect(count('edit')).toBe(0);
  });
  it('계획이 빠뜨려 다시 물은 내용도 기존 합의와 비교한 뒤에 화면을 고친다', async () => {
    const { id } = await make();
    answers.plan = () => ({
      ...noPlan,
      tasks: [{ unit: 'a1', what: '저장 없애기', notes: [], refs: ['cp1'] }],
    });
    answers.notes = () => ({ notes: [changes('저장을 없앤다', { refs: ['cp1'] })] });
    asked = [];
    const view = await next(id, 1, '저장을 없앤다');
    expect(view.proposals).toMatchObject([{ proposal: '저장을 없앤다' }]);
    expect(asked.find((x) => x.kind === 'notes')!.prompt).toContain('a1i1q1 정리');
    expect(count('edit')).toBe(0);
  });
  it('규칙을 자동으로 고칠 때도 틀린 규칙만 고치고, 합의한 계산은 그대로 둔다', async () => {
    const { id } = await make();
    const extra = (code: string) => ({
      ...priceRule(code),
      name: 'extra',
      refs: ['cp1'],
      quote: '메모를 둔다',
    });
    answers.plan = () => ({
      ...noPlan,
      rules: [extra('(db,x)=>9')],
      notes: [note(['cp1'], '메모를 둔다')],
    });
    check = (demo): Problems =>
      demo.base.rules.some((x) => x.code === '(db,x)=>9') ? { rules: ['extra[10] 결과 9'] } : {};
    answers.rules = () => ({ rules: [priceRule('(db,x)=>0'), extra('(db,x)=>x+7')] });
    await next(id, 1, '메모를 둔다');
    const made = await html(id, 2);
    expect(made).toContain('x+7');
    expect(made).not.toContain('(db,x)=>0');
  });
  it('합의한 규칙이 틀렸다고 나와도 회차가 자동으로 계산을 바꾸지 않고 문제로 남긴다', async () => {
    const { id } = await make();
    answers.plan = () => ({ ...noPlan, notes: [note(['cp1'], '메모를 둔다')] });
    check = () => ({ rules: ['price[10] 결과 9'] });
    answers.rules = () => ({ rules: [priceRule('(db,x)=>0')] });
    const view = await next(id, 1, '메모를 둔다');
    expect(view.problems.join()).toContain('price[10]');
    expect(await html(id, 2)).not.toContain('(db,x)=>0');
  });
  it('새로 만든 규칙도 맞게 나온 것은 자동 고치기가 바꾸지 않는다', async () => {
    const other = (code: string) => ({ ...priceRule(code), name: 'extra' });
    answers.base = (p) => ({
      ...(normal.base(p) as object),
      rules: [priceRule('(db,x)=>x'), other('(db,x)=>9')],
    });
    check = (demo): Problems =>
      demo.base.rules.some((r) => r.code === '(db,x)=>9') ? { rules: ['extra[10] 결과 9'] } : {};
    answers.rules = () => ({ rules: [priceRule('(db,x)=>0'), other('(db,x)=>x+7')] });
    const { id } = await make();
    const made = await html(id, 1);
    expect(made).toContain('x+7');
    expect(made).not.toContain('(db,x)=>0');
  });
});

/** AI가 관계나 근거를 틀리게 답해도 앱이 직접 비교해 막는다. */
describe('AI가 틀리게 답한 회차', () => {
  const next = async (id: string, body: string) => {
    await demos.change(id, {
      text: '',
      base: 1,
      materials: [{ type: 'text', name: '회차', body }],
    });
    return settled(id);
  };
  const made = async (id: string, n = 2) =>
    JSON.parse(await readFile(join(folder, 'demos', id, `v${n}.json`), 'utf8')) as Demo;
  const said = (text: string, over: object = {}) => ({
    ...note(['cp1'], text, ['s_a']),
    replaces: 'n1',
    relation: '바꿈',
    ...over,
  });
  it.each([
    ['새 내용', ''],
    ['보완', 'n1'],
  ])('관계를 %s(이)라고 해도 합의한 계산과 다르면 제안으로 남긴다', async (relation, replaces) => {
    const { id } = await make();
    answers.plan = () => ({
      ...noPlan,
      rules: [{ ...priceRule('(db,x)=>0'), refs: ['cp1'], quote: '무료로 한다' }],
      notes: [said('무료로 한다', { relation, replaces })],
      tasks: [{ unit: 'a1', what: '금액 지우기', notes: [], refs: ['cp1'] }],
    });
    const view = await next(id, '무료로 한다');
    expect(view.proposals).toMatchObject([{ note: 'n1', proposal: '무료로 한다' }]);
    expect((await made(id)).base.rules.map((r) => r.code)).toEqual(['(db,x)=>x']);
    expect(count('edit')).toBe(0);
  });
  it('이번에 고칠 일이 없던 화면은 새 문제가 나와도 자동으로 고치지 않고 남긴다', async () => {
    const { id } = await make();
    answers.plan = () => ({ ...noPlan, notes: [note(['cp1'], '메모', [])] });
    check = () => ({ a1: ['s_a: 새로 찾은 것'] });
    answers.fix = () => ({ edits: [{ old: '저장', new: '확정' }] });
    const view = await next(id, '메모를 둔다');
    expect((await made(id)).scripts.a1).toBe(page('s_a'));
    expect(view.problems).toEqual(['a1 s_a: 새로 찾은 것']);
  });
  it('화면이 적히지 않은 합의의 제안도 근거 없는 할 일을 막고, 막은 일의 글을 시연에 있다고 하지 않는다', async () => {
    answers.notes = (p) => ({
      notes: numbers(p).map((r) => note([r], undefined, r === 'a1i1q1' ? [] : undefined)),
    });
    const { id } = await make();
    answers.plan = () => ({
      ...noPlan,
      notes: [said('저장을 없앤다', { screens: [] }), note(['cp2'], '메모를 둔다', ['s_a'])],
      tasks: [{ unit: 'a1', what: '저장 없애기', notes: [], refs: [] }],
    });
    const view = await next(id, '저장을 없앤다\n\n메모를 둔다');
    expect(count('edit')).toBe(0);
    expect((await made(id)).notes.at(-1)).toMatchObject({ text: '메모를 둔다', shown: '없음' });
    expect(view.unsure.join()).toContain('저장 없애기');
  });
  it('글이 같아도 상태나 화면 항목이 다르면 합의를 바꾸지 않고 제안으로 보인다', async () => {
    const { id } = await make();
    answers.plan = () => ({ ...noPlan, notes: [said('a1i1q1 정리', { status: '미확정' })] });
    const view = await next(id, '다시 논의한다');
    expect((await made(id)).notes[0]!.status).toBe('합의');
    expect(view.proposals).toMatchObject([{ proposal: 'a1i1q1 정리 (미확정)' }]);
  });
  it('정해지지 않은 내용의 항목은 화면에 두지 않는다', async () => {
    const { id } = await make();
    const add = {
      kind: '버튼',
      text: '즉시 환불',
      places: ['s_a'],
      replaces: '저장',
      uses: [],
      quote: '즉시 환불 버튼',
    };
    answers.plan = () => ({ ...noPlan, notes: [said('즉시 환불', { replaces: '', adds: [add] })] });
    await next(id, '저장 대신 즉시 환불 버튼을 둔다');
    expect((await made(id)).notes.at(-1)).toMatchObject({ status: '미확정', adds: [] });
  });
  it('방향만 합의한 글에 덧붙인 것도 기존 글을 지우지 않는다', async () => {
    answers.notes = (p) => ({
      notes: numbers(p).map((r) => ({ ...note([r]), status: '방향만 합의' })),
    });
    const { id } = await make();
    answers.plan = () => ({ ...noPlan, notes: [said('덧붙인 말', { relation: '보완' })] });
    await next(id, '덧붙인 말');
    expect((await made(id)).notes.map((n) => n.text)).toEqual(
      expect.arrayContaining(['a1i1q1 정리', '덧붙인 말'])
    );
  });
  it('보완으로 보고 함께 둔 것은 다음 버전에서도 알린다', async () => {
    const { id } = await make();
    answers.plan = () => ({ ...noPlan, notes: [said('덧붙인 말', { relation: '보완' })] });
    expect((await next(id, '덧붙인 말')).unsure.join()).toContain('보완');
    answers.plan = () => ({ ...noPlan, tasks: [{ unit: 'b1', what: 'x', notes: [], refs: [] }] });
    await demos.change(id, { text: '단추', base: 2 });
    const view = await settled(id);
    expect(view.versions).toHaveLength(3);
    expect(view.unsure.join()).toContain('보완');
  });
  it('정리본만 있던 시연에 시안을 넣으면 공통 자료부터 정한다', async () => {
    answers.menu = () => ({ screens: [] });
    const { id } = await make([{ type: 'text', name: '회의', body: '환불은 7일 안에 한다' }]);
    answers.plan = () => ({
      ...noPlan,
      screens: [{ id: 's_b', unit: 'b1', menu: '업무', title: '환불', from: ['b1i1'] }],
    });
    await demos.change(id, { text: '', base: 1, materials: [plan('환불')] });
    expect((await settled(id)).work?.state).toBe('done');
    expect((await made(id)).base.tables).toHaveLength(1);
    expect(asked.find((x) => x.kind === 'part')!.prompt).toContain('"rows"');
  });
});

describe('막힌 회차 이어 하기', () => {
  it('제안을 하나만 두던 때의 버전도 열고, 그 제안을 받아들일 수 있다', async () => {
    const { id } = await make();
    const path = join(folder, 'demos', id, 'v1.json');
    const old = JSON.parse(await readFile(path, 'utf8')) as { notes: Record<string, unknown>[] };
    const bare = ({ topic: _, teams: __, talk: ___, ...n }: Record<string, unknown>) => n;
    old.notes = old.notes.map(bare);
    old.notes[0]!.proposal = {
      ...bare(old.notes[1]!),
      id: undefined,
      text: '무료로 한다',
      round: 2,
    };
    await writeFile(path, JSON.stringify(old));
    const [p] = (await demos.view(id)).proposals;
    expect(p).toMatchObject({ note: 'n1', proposal: '무료로 한다', round: 2 });
    expect(await html(id, 1)).toContain('무료로 한다');
    answers.plan = () => ({ ...noPlan, rules: [priceRule('(db,x)=>0')] });
    await demos.change(id, { text: '바꿔 주세요', base: 1, adopt: p!.id });
    expect(await settled(id)).toMatchObject({ work: { state: 'done' }, proposals: [] });
  });
  it('되물음에 답하면 올린 자료를 그대로 두고 이어 한다', async () => {
    const { id } = await make();
    answers.plan = (p) =>
      p.includes('전체 회원') ? noPlan : { ...noPlan, question: '누구에게 적용하나요?' };
    await demos.change(id, { text: '', base: 1, materials: [plan('환불')] });
    expect((await settled(id)).work).toMatchObject({
      state: 'stopped',
      question: '누구에게 적용하나요?',
    });
    await demos.retry(id, '전체 회원');
    const view = await settled(id);
    expect(view.versions).toHaveLength(2);
    expect(view.materials).toHaveLength(3);
  });
  it('이미 등록한 자료는 다시 넣지 않고, 모두 같으면 알린다', async () => {
    const { id } = await make();
    await expect(
      demos.change(id, { text: '', base: 1, materials: [materials[0]!] })
    ).rejects.toThrow('이미 등록한');
    await demos.change(id, { text: '', base: 1, materials: [materials[0]!, plan('환불')] });
    expect((await settled(id)).materials).toHaveLength(3);
  });
  it('목록을 저장하지 못했으면 완료라고 하지 않고, 다시 켜도 같은 버전이 보인다', async () => {
    const { id } = await make();
    const path = join(folder, 'demos', id, 'demo.json');
    answers.plan = () => ({ ...noPlan, rules: [priceRule('(db,x)=>x*2')] });
    const before = await readFile(path, 'utf8');
    check = () => (rmSync(path), mkdirSync(path), {});
    await demos.change(id, { text: '금액', base: 1 });
    expect(await settled(id)).toMatchObject({
      versions: [{ number: 1 }],
      work: { state: 'stopped' },
    });
    await rm(path, { recursive: true });
    await writeFile(path, before);
    check = () => ({});
    await demos.retry(id);
    expect((await settled(id)).versions).toHaveLength(2);
    demos = open();
    expect((await demos.view(id)).versions).toHaveLength(2);
  });
});

describe('회차 자료를 빠짐없이', () => {
  it('새 화면이 없는 글도 정리글에서 빠진 번호를 다시 묻는다', async () => {
    const { id } = await make();
    answers.notes = () => ({ notes: [note(['cp2'], '둘째 결정')] });
    answers.plan = () => ({ ...noPlan, notes: [{ ...note(['cp1'], '첫 결정'), replaces: '' }] });
    const summary: DemoMaterial = { type: 'text', name: '2차 요약', body: '첫째\n\n둘째' };
    await demos.change(id, { text: '', base: 1, materials: [summary] });
    const view = await settled(id);
    expect(view.versions[1]!.counts).toMatchObject({ refs: 6, linked: 6 });
    expect(await html(id, 2)).toContain('둘째 결정');
  });
});

describe('요청 받기', () => {
  it('형식이 다른 요청, 없는 그림, 폴더 밖을 가리키는 번호를 받지 않는다', async () => {
    const send = (body: object) => runDemoCommand(demos, JSON.stringify(body));
    await expect(send({ op: 'view', id: '../../etc' })).rejects.toThrow();
    await expect(send({ op: 'create', title: 'x', materials: [] })).rejects.toThrow();
    await expect(
      send({
        op: 'create',
        title: 'x',
        materials: [{ type: 'picture', name: 'p', pictures: ['a'.repeat(64)] }],
      })
    ).rejects.toThrow('저장되지 않은 그림');
    await expect(
      send({ op: 'picture', jpeg: Buffer.from('<svg>').toString('base64') })
    ).rejects.toThrow();
    expect(() => readDemoAddress('/../../demo.json')).toThrow();
  });
});
