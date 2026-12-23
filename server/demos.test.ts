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
});
const priceRule = (code: string) => ({
  name: 'price',
  meaning: '금액',
  refs: ['a1i1q1'],
  quote: '예약 하나',
  code,
  examples: [{ args: '[10]', expected: '10' }],
});
const items = [{ kind: '버튼', text: '저장', value: '', sample: false }];
const page = (id: string, body = '') =>
  `Demo.screen('${id}',(el)=>{el.innerHTML='<button>저장</button>';${body}})`;
const noPlan = {
  summary: '바꿈',
  question: '',
  rules: [],
  columns: [],
  notes: [],
  screens: [],
  tasks: [],
};

/** 무엇을 물었는지 지시문의 첫머리로 가려 답한다. */
type Kind = 'items' | 'menu' | 'base' | 'part' | 'notes' | 'fix' | 'plan' | 'edit' | 'rules';
const kindOf = (prompt: string): Kind =>
  /^첨부한 시안/.test(prompt)
    ? 'items'
    : /^자료를 시연의/.test(prompt)
      ? 'menu'
      : /^여러 사람이/.test(prompt)
        ? 'base'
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
  plan: () => noPlan,
};
const ask: AskAI = async (schema, prompt, _pictures, signal) => {
  const kind = kindOf(prompt);
  asked.push({ kind, prompt });
  await new Promise((done) => setTimeout(done, 1));
  signal.throwIfAborted();
  const parsed = schema.safeParse((answers[kind] ?? normal[kind])(prompt));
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
      items: [{ kind: '입력칸', text: '반납 메모', value: '', sample: false }],
    });
    let made: Demo | undefined;
    check = (demo) => ((made = demo), {});
    await make([await drawn('대출', 1)]);
    const order = asked.map((x) => x.kind);
    expect(order.indexOf('items')).toBeLessThan(order.indexOf('base'));
    expect(prompts('base')[0]).toContain('a1i1.1 입력칸 반납 메모');
    expect(prompts('part')[0]).toContain('a1i1.1 입력칸 반납 메모');
    expect(made!.items.a1i1).toEqual([
      { id: 'a1i1.1', kind: '입력칸', text: '반납 메모', value: '', sample: false },
    ]);
  });
  it('시안의 이름에 뜻이 없어도 읽은 제목으로 메뉴를 정하게 한다', async () => {
    answers.items = () => ({
      items: [{ kind: '제목', text: '반납 처리', value: '', sample: false }],
    });
    await make([await drawn('대출', 1)]);
    expect(prompts('menu')[0]).toContain('반납 처리');
  });
  it('같은 그림은 한 번만 읽는다', async () => {
    await make([await drawn('대출', 1), await drawn('반납', 1), await drawn('회원', 2)]);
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
    answers.plan = () => ({ ...noPlan, tasks: [{ unit: 'b1', what: '단추 이름', notes: [] }] });
    let after: Demo | undefined;
    check = (demo) => ((after = demo), {});
    await change(id);
    await settled(id);
    expect(after!.scripts).toEqual({ a1: page('s_a'), b1: page('s_b').replace('저장', '확정') });
  });
  it('고칠 곳을 못 찾거나 새 문제가 생기면 이전 버전을 그대로 둔다', async () => {
    const { id } = await make();
    answers.plan = () => ({ ...noPlan, tasks: [{ unit: 'b1', what: '단추 이름', notes: [] }] });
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
    answers.plan = () => ({ ...noPlan, tasks: [{ unit: 'b1', what: '단추 이름', notes: [] }] });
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
    answers.plan = () => ({ ...noPlan, tasks: [{ unit: 'b1', what: '단추 이름', notes: [] }] });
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
      { id: 'n1', text: 'a1i1q1 정리', proposal: '무료로 한다', round: 2 },
    ]);
    const made = await html(id, 2);
    expect(made).toContain('2차 시연 v2');
    expect(made).not.toContain('(db,x)=&gt;0');
    expect(made).not.toContain('(db,x)=>0');
    await demos.keep(id, 'n1');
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
      tasks: [{ unit: 'a1', what: '저장 버튼 없애기', notes: ['n1'] }],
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
