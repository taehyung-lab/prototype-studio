import { expect, test, type Page } from '@playwright/test';
import type { Demo } from '../../src/features/demos/model/demo';
import { demoHtml } from '../../src/features/demos/model/demo-html';
import { paintDemo } from '../../src/features/demos/model/paint-screen';
import {
  placeItems,
  soundHolds,
  soundSpec,
  type Action,
  type Condition,
} from '../../src/features/demos/model/screen-spec';
import { viewItems, type Item } from '../../src/features/demos/model/source';
import { pressEverything } from '../../server/demo-check';

/** 도서 대출: 목록(a1i1), 등록 창(a1i2), 조회(a1i3), 수정(a1i4). AI 없이 설계서만으로 그린다. */
type Cell = [Item['kind'], string, string?, { rows?: string[]; hint?: boolean }?];
const view = (id: string, popup: boolean, lines: Cell[][]) =>
  placeItems(id, {
    popup,
    lines: lines.map((cells) => ({
      box: '본문',
      table: cells.some(([kind]) => kind === '표의 열'),
      cells: cells.map(([kind, text, value = '', { rows = [], hint = false } = {}], i) => ({
        kind,
        text,
        value,
        rows,
        hint,
        sample: false,
        x: i * 20,
        w: 18,
        look: '보통',
        tall: false,
      })),
    })),
  });
const drawn = {
  a1i1: view('a1i1', false, [
    [['제목', '대출 목록']],
    [
      ['선택상자', '검색어', '회원'],
      ['입력칸', '검색어'],
      ['버튼', '검색'],
      ['버튼', '초기화'],
    ],
    [
      ['선택상자', '일괄 상태', '반납'],
      ['버튼', '변경'],
      ['버튼', '등록'],
      ['버튼', '안내문 보내기'],
    ],
    [
      ['체크박스', '[체크박스]'],
      ['체크박스', '[체크박스]'],
      ['표의 열', '회원', '한서점', { rows: ['한서점', '윤책방'] }],
      ['표의 열', '도서', '', { rows: ['제목 : 바다\n번호 : B1', '제목 : 숲\n번호 : B2'] }],
      ['표의 열', '상태', '연체', { rows: ['연체', '대출중'] }],
    ],
  ]),
  a1i2: view('a1i2', true, [
    [['제목', '대출 등록']],
    [
      ['입력칸', '회원 *', '이름을 입력', { hint: true }],
      ['입력칸', '번호 *', '도서 번호', { hint: true }],
    ],
    [
      ['버튼', '저장'],
      ['버튼', '취소'],
    ],
  ]),
  a1i3: view('a1i3', false, [
    [['제목', '대출 조회']],
    [
      ['글', '회원', '한서점'],
      ['글', '상태', '연체'],
    ],
    [
      ['버튼', '수정'],
      ['버튼', '반납 처리'],
    ],
  ]),
  a1i4: view('a1i4', false, [
    [['제목', '대출 수정']],
    [['입력칸', '회원 *', '한서점']],
    [['버튼', '저장하기']],
  ]),
};
const items = Object.fromEntries(Object.entries(drawn).map(([v, d]) => [v, d.items]));
const layout = Object.fromEntries(Object.entries(drawn).map(([v, d]) => [v, d.layout]));
const find = (view: string, kind: string, text: string) =>
  items[view]!.find((x) => x.kind === kind && x.text === text)!.id;
const quote = '새로 등록하면 상태는 대출중으로 시작하고 같은 번호는 다시 빌릴 수 없다';
const source = { q1: quote };
const act = (
  view: string,
  text: string,
  over: Partial<Action> & Pick<Action, 'do'>,
  kind = '버튼'
): Action => ({
  items: [find(view, kind, text)],
  to: '',
  sets: [],
  basis: '이름',
  ref: '',
  quote: '',
  question: '',
  ...over,
});
const actions = [
  act('a1i1', '검색', { do: '검색' }),
  act('a1i1', '초기화', { do: '초기화' }),
  act('a1i1', '등록', { do: '화면 열기', to: 'a1i2' }),
  act('a1i1', '변경', {
    do: '선택한 행 바꾸기',
    sets: [{ field: '상태', value: '', ref: '', quote: '' }],
  }),
  act('a1i1', '회원', { do: '화면 열기', to: 'a1i3' }, '표의 열'),
  act('a1i2', '저장', {
    do: '저장',
    to: 'a1i1',
    sets: [{ field: '상태', value: '대출중', ref: 'q1', quote }],
  }),
  act('a1i2', '취소', { do: '닫기' }),
  act('a1i3', '수정', { do: '화면 열기', to: 'a1i4' }),
  act('a1i3', '반납 처리', {
    do: '값 바꾸기',
    sets: [{ field: '상태', value: '', ref: '', quote: '' }],
  }),
  act('a1i4', '저장하기', { do: '저장', to: 'a1i3' }),
];
const conditions: Condition[] = [
  {
    view: 'a1i1',
    kind: '검색어',
    items: [find('a1i1', '선택상자', '검색어'), find('a1i1', '입력칸', '검색어')],
    field: '',
  },
  { view: 'a1i1', kind: '바꿀 값', items: [find('a1i1', '선택상자', '일괄 상태')], field: '상태' },
];
const holds = {
  lists: [
    {
      view: 'a1i1',
      of: '대출',
      items: ['회원', '도서', '상태'].map((t) => find('a1i1', '표의 열', t)),
    },
  ],
  forms: (
    [
      ['a1i2', '등록'],
      ['a1i3', '조회'],
      ['a1i4', '수정'],
    ] as const
  ).map(([view, mode]) => ({ view, of: '대출', mode })),
};
const make = (change: Partial<Parameters<typeof soundSpec>[0]> = {}): Demo => {
  const spec = soundSpec(
    {
      actions,
      conditions,
      unique: [{ view: 'a1i2', fields: ['번호'], ref: 'q1', quote }],
      waiting: [],
      choices: [],
      enter: true,
      ...change,
    },
    items,
    holds,
    new Set(Object.keys(items)),
    source
  );
  const demo = {
    screens: [
      {
        id: 'loans',
        unit: 'a1',
        menu: '대출',
        title: '대출',
        from: ['a1i1', 'a1i2', 'a1i3', 'a1i4'],
      },
    ],
    notes: [],
    items,
    layout,
    holds,
    specs: { a1: spec },
  };
  const { tables, scripts } = paintDemo(demo);
  return { ...demo, base: { tables, rules: [], css: '' }, scripts, problems: [], unsure: [] };
};
const open = async (page: Page, demo = make()) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.setContent(demoHtml({ title: '시연', label: '1차', demo, products: { a1: '대출' } }));
  const stage = page.frameLocator('#demo');
  await expect(stage.getByRole('heading', { name: '대출 목록' })).toBeVisible();
  const box = stage.locator('#modal:not([hidden]), #stage').last();
  return {
    stage,
    box,
    rows: stage.locator('#stage tbody tr'),
    press: (name: string) => box.getByRole('button', { name, exact: true }).click(),
    fill: (name: string, text: string) => box.getByRole('textbox', { name }).fill(text),
    said: stage.getByRole('status'),
    see: (view: string) => page.getByLabel('시안 상태').selectOption(view),
  };
};

test('시안의 값을 글자 그대로 보이고, 앱의 검사에서 빠지거나 지어낸 것이 없다', async ({
  page,
}) => {
  const { rows, see, box } = await open(page);
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText('윤책방');
  await expect(rows.nth(1)).toContainText('제목 : 숲');
  await see('a1i2');
  await expect(box.getByRole('textbox', { name: '회원' })).toHaveValue('');
  await expect(box.getByRole('textbox', { name: '회원' })).toHaveAttribute(
    'placeholder',
    '이름을 입력'
  );
  await see('a1i4');
  await expect(box.getByRole('textbox', { name: '회원' })).toHaveValue('한서점');
  const checked = await pressEverything(make(), new AbortController().signal, quote);
  expect(checked.problems).toEqual({});
});
test('등록하면 목록에 시안과 같은 모양으로 나오고, 빈칸과 겹치는 번호는 막는다', async ({
  page,
}) => {
  const { rows, press, fill, said, stage } = await open(page);
  await press('등록');
  await press('저장');
  await expect(said).toContainText('회원, 번호');
  await fill('회원', '새회원');
  await fill('번호', 'B2');
  await press('저장');
  await expect(said).toContainText('이미 있어');
  await fill('번호', 'B9');
  await press('저장');
  await expect(stage.locator('#modal')).toBeHidden();
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(2)).toContainText('새회원');
  await expect(rows.nth(2)).toContainText('번호 : B9');
  await expect(rows.nth(2)).toContainText('대출중');
});
test('Enter와 버튼으로 찾고, 초기화하면 처음 목록이 된다', async ({ page }) => {
  const { rows, press, fill, box } = await open(page);
  await fill('검색어', '윤');
  await box.getByRole('textbox', { name: '검색어' }).press('Enter');
  await expect(rows).toHaveCount(1);
  await fill('검색어', '한서; 윤책');
  await press('검색');
  await expect(rows).toHaveCount(2);
  await fill('검색어', '없는 회원');
  await press('검색');
  await expect(rows).toHaveCount(0);
  await press('초기화');
  await expect(rows).toHaveCount(2);
  const quiet = await open(page, make({ enter: false }));
  await quiet.fill('검색어', '윤');
  await quiet.box.getByRole('textbox', { name: '검색어' }).press('Enter');
  await expect(quiet.rows).toHaveCount(2);
});
test('고른 행을 조회하고 고치면 그 행만 바뀌고, 공용 뒤로로 돌아온다', async ({ page }) => {
  const { stage, rows, press, fill } = await open(page);
  await rows.nth(1).getByText('윤책방').click();
  await expect(stage.getByText('윤책방')).toBeVisible();
  await expect(stage.getByText('대출중')).toBeVisible();
  await press('수정');
  await fill('회원', '고친이름');
  await press('저장하기');
  await expect(stage.getByRole('heading', { name: '대출 조회' })).toBeVisible();
  await expect(stage.getByText('고친이름')).toBeVisible();
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: '뒤로' }).click();
  await expect(rows.nth(0)).toContainText('한서점');
  await expect(rows.nth(1)).toContainText('고친이름');
});
test('선택한 행만 고른 값으로 바꾼다', async ({ page }) => {
  const { rows, press, said } = await open(page);
  await press('변경');
  await expect(said).toContainText('선택한 것이 없습니다');
  await rows.nth(0).getByRole('checkbox').check();
  await press('변경');
  await expect(rows.nth(0)).toContainText('반납');
  await expect(rows.nth(1)).toContainText('대출중');
});
test('정하지 않은 일은 움직이지 않고, 전체 정리에 물음으로 보인다', async ({ page }) => {
  const { press, said } = await open(page);
  await press('안내문 보내기');
  await expect(said).toContainText('자료에 동작이 없습니다: 안내문 보내기');
  await page.getByRole('button', { name: '전체 정리' }).click();
  await expect(page.locator('#doc')).toContainText("'안내문 보내기'을(를) 누르면 무엇을 하나요?");
});
test('등록 시안에 예시 값이 그려져 있어도 새 행을 만들고, 그 예시를 고치지 않는다', async ({
  page,
}) => {
  const example = structuredClone(make());
  for (const [i, value] of ['예시회원', 'B7'].entries()) {
    example.items.a1i2![1 + i]!.value = value;
    example.layout!.a1i2!.lines[1]!.cells[i]!.hint = false;
  }
  const { tables, scripts } = paintDemo(example as Parameters<typeof paintDemo>[0]);
  const { rows, press, fill } = await open(page, {
    ...example,
    base: { ...example.base, tables },
    scripts,
  });
  for (const [name, n] of [
    ['첫회원', 3],
    ['둘째회원', 4],
  ] as const) {
    await press('등록');
    await fill('회원', name);
    await fill('번호', 'N' + n);
    await press('저장');
    await expect(rows).toHaveCount(n);
    await expect(rows.last()).toContainText(name);
  }
});
test('근거로 옮긴 원문은 내려받는 문서에 넣지 않는다', () => {
  const html = demoHtml({ title: '시연', label: '1차', demo: make(), products: { a1: '대출' } });
  expect(html).toContain('대출중');
  expect(html).not.toContain(quote.slice(0, 15));
});
test('기간 버튼과 적은 날짜로 찾고, 접은 자리는 화면을 다시 열면 펼쳐진다', async ({ page }) => {
  const day = (ago: number) => new Date(Date.now() - ago * 86400000).toISOString().slice(0, 10);
  const dates = [day(2), day(40)];
  const { items, layout } = view('a1i1', false, [
    [['제목', '반납 목록']],
    [
      ['제목', '검색'],
      ['버튼', '[위쪽 화살표]'],
    ],
    [
      ['라디오', '전체', '체크됨'],
      ['버튼', '7일 전'],
      ['선택상자', '기간', '반납일'],
      ['입력칸', ''],
      ['버튼', '검색'],
    ],
    [['표의 열', '반납일', dates[0]!, { rows: dates }]],
  ]);
  layout.lines[1]!.box = '제목띠';
  layout.lines[3]!.box = '바닥띠';
  const id = (n: number) => 'a1i1.' + n;
  const base = { to: '', sets: [], basis: '이름' as const, ref: '', quote: '', question: '' };
  const spec = soundSpec(
    {
      actions: [
        { ...base, items: [id(3)], do: '접고 펴기' },
        { ...base, items: [id(5)], do: '기간 고르기' },
        { ...base, items: [id(8)], do: '검색' },
      ],
      // 버튼과 날짜 칸을 따로 적은 답도 한 시안의 기간은 하나다.
      conditions: [
        { view: 'a1i1', kind: '기간', items: [id(4), id(5)], field: '' },
        { view: 'a1i1', kind: '기간', items: [id(6), id(7)], field: '' },
      ],
      unique: [],
      waiting: [],
      choices: [{ item: id(6), values: ['등록일'], ref: 'q1' }],
      enter: false,
    },
    { a1i1: items },
    holds,
    new Set(['a1i1']),
    { q1: '반납일이나 등록일로 찾는다' }
  );
  const demo = {
    screens: [{ id: 'back', unit: 'a1', menu: '반납', title: '반납', from: ['a1i1'] }],
    notes: [],
    items: { a1i1: items },
    layout: { a1i1: layout },
    holds: { lists: [{ view: 'a1i1', of: '반납', items: [id(9)] }], forms: [] },
    specs: { a1: spec },
  };
  const { tables, scripts } = paintDemo(demo);
  const made: Demo = {
    ...demo,
    base: { tables, rules: [], css: '' },
    scripts,
    problems: [],
    unsure: [],
  };
  await page.setContent(demoHtml({ title: '시연', label: '1차', demo: made, products: {} }));
  const stage = page.frameLocator('#demo');
  const cells = stage.getByRole('cell');
  await expect(cells).toHaveText(dates);
  await stage.getByRole('button', { name: '7일 전' }).click();
  await expect(stage.getByRole('radio')).not.toBeChecked();
  await stage.getByRole('button', { name: '검색' }).click();
  await expect(cells).toHaveText([dates[0]!]);
  await stage.getByRole('textbox', { name: '기간' }).fill(`${day(50)} ~ ${day(30)}`);
  await stage.getByRole('button', { name: '검색' }).click();
  await expect(cells).toHaveText([dates[1]!]);
  // 이 목록에 없는 날짜를 기준으로 고르면 아무것도 없는 척하지 않고 까닭을 알린다.
  await stage.getByRole('combobox').selectOption('등록일');
  await stage.getByRole('button', { name: '검색' }).click();
  await expect(stage.getByRole('status')).toContainText('이 목록에 없는 항목');
  await expect(cells).toHaveText(dates);
  await stage.getByRole('button', { name: '[위쪽 화살표]' }).click();
  await expect(stage.getByRole('radio')).toBeHidden();
  const { problems } = await pressEverything(made, new AbortController().signal);
  expect(problems).toEqual({});
});
test('표 안의 체크박스, 나란한 두 표, 이름 없는 열, 버튼에 딸린 글을 모두 보인다', async ({
  page,
}) => {
  const odd = view('a1i1', false, [
    [['제목', '대출 목록']],
    [['버튼', '1회차 반납', '2026-03-20 20:00']],
    [
      ['버튼', '[위쪽 꺾쇠]'],
      ['버튼', '[모래시계]'],
    ],
    [
      ['체크박스', ''],
      ['체크박스', ''],
      ['표의 열', '회원', '', { rows: ['한서점', '윤책방'] }],
      ['표의 열', '', '', { rows: ['추가됨', '고쳐짐'] }],
      ['체크박스', '문자 받기', '체크됨'],
      ['체크박스', '우편 받기'],
      ['표의 열', '가입 신청', '', { rows: ['정새봄'] }],
    ],
  ]);
  const id = (n: number) => 'a1i1.' + n;
  const demo = {
    ...make(),
    screens: [{ id: 'loans', unit: 'a1', menu: '대출', title: '대출', from: ['a1i1'] }],
    items: { a1i1: odd.items },
    layout: { a1i1: odd.layout },
    holds: {
      lists: [
        { view: 'a1i1', of: '대출', items: [id(7), id(8)] },
        { view: 'a1i1', of: '신청', items: [id(11)] },
      ],
      forms: [],
    },
  };
  const spec = soundSpec(
    { actions: [], conditions: [], unique: [], waiting: [], choices: [], enter: false },
    demo.items,
    demo.holds,
    new Set(['a1i1']),
    {}
  );
  const { tables, scripts } = paintDemo({ ...demo, specs: { a1: spec } });
  const made = { ...demo, specs: { a1: spec }, base: { ...demo.base, tables }, scripts };
  const { stage } = await open(page, made);
  await expect(stage.getByRole('table')).toHaveCount(2);
  await expect(stage.getByRole('table').nth(1).locator('tbody tr')).toHaveCount(1);
  await expect(stage.getByRole('checkbox', { name: '문자 받기' })).toBeChecked();
  await expect(stage.getByText('2026-03-20 20:00')).toBeVisible();
  // 아는 모양은 그림 글자로, 모르는 모양은 읽은 말 그대로 보인다.
  await expect(stage.getByRole('button', { name: '[위쪽 꺾쇠]' })).toHaveText('⌃');
  await expect(stage.getByRole('button', { name: '[모래시계]' })).toHaveText('모래시계');
  const { problems } = await pressEverything(made, new AbortController().signal);
  expect(problems).toEqual({});
});
test('시안 없이 글만 있는 화면에서도 저장하면 아래 목록에 나오고, 겹치면 막는다', async ({
  page,
}) => {
  const rule =
    '빌리기를 누르면 대여 목록에 더하고 상태는 대여중이다. 같은 물품은 두 번 빌릴 수 없다';
  const adds = [
    ['입력칸', '물품'],
    ['버튼', '빌리기'],
    ['표의 열', '물품'],
    ['표의 열', '상태'],
    ['제목', '대출 목록'],
    // 다음 회차가 더한 칸과 열이다. 목록을 정한 뒤에 생겨 목록의 항목에는 없다.
    ['입력칸', '비고'],
    ['표의 열', '비고'],
  ].map(([kind, text]) => ({ kind, text, places: ['lend'], rows: [], replaces: '' }));
  const base = make();
  const demo = {
    ...base,
    screens: [{ id: 'lend', unit: 'a1', menu: '대출', title: '대출 목록', from: [] }],
    notes: [
      { id: 'n1', refs: ['q1'], topic: '', text: rule, status: '합의', teams: [], talk: '', adds },
    ] as unknown as Demo['notes'],
    items: {},
    layout: {},
  };
  const items = { lend: viewItems(demo, 'lend') };
  const save = {
    ...act('a1i2', '저장', { do: '저장' }),
    items: ['n1.2'],
    sets: [{ field: '상태', value: '대여중', ref: 'q1', quote: '상태는 대여중이다' }],
  };
  const holds = soundHolds(
    { lists: [{ view: 'n1', of: '대여', items: ['n1.3', 'n1.4'] }], forms: [] },
    items,
    [save]
  );
  const spec = soundSpec(
    {
      actions: [save],
      conditions: [],
      unique: [
        { view: 'n1', fields: ['물품'], ref: 'q1', quote: '같은 물품은 두 번 빌릴 수 없다' },
      ],
      waiting: [],
      choices: [],
      enter: false,
    },
    items,
    holds,
    new Set(['lend']),
    { q1: rule }
  );
  const { tables, scripts } = paintDemo({ ...demo, holds, specs: { a1: spec } });
  const made = { ...demo, holds, specs: { a1: spec }, base: { ...demo.base, tables }, scripts };
  const { rows, press, fill, said, box } = await open(page, made);
  // 글은 자리를 말하지 않으므로 나중에 더한 칸도 적고, 누르고, 목록을 보는 차례에 둔다.
  const top = async (role: 'textbox' | 'button' | 'columnheader', name: string) =>
    (await box.getByRole(role, { name, exact: true }).boundingBox())!.y;
  expect(await top('textbox', '비고')).toBeLessThan(await top('button', '빌리기'));
  expect(await top('button', '빌리기')).toBeLessThan(await top('columnheader', '상태'));
  await fill('물품', '빔프로젝터');
  await fill('비고', '충전기 포함');
  await press('빌리기');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('충전기 포함');
  await expect(rows).toContainText('대여중');
  await fill('물품', '빔프로젝터');
  await press('빌리기');
  await expect(said).toContainText('이미 있어');
  await expect(rows).toHaveCount(1);
  const { problems } = await pressEverything(made, new AbortController().signal, rule);
  expect(problems).toEqual({});
});
test('목록 없이 번호로 한 건을 찾아 보이고, 바로 연 조회 시안은 목록의 같은 행과 이어진다', async ({
  page,
}) => {
  const lookup = view('b1i1', false, [
    [['제목', '내 대출 확인']],
    [
      ['입력칸', '회원', '이름', { hint: true }],
      ['버튼', '확인하기'],
    ],
    [
      ['글', '회원', '한서점'],
      ['글', '상태', '연체'],
    ],
  ]);
  const button = lookup.items.find((x) => x.text === '확인하기')!.id;
  const base = { to: '', sets: [], basis: '이름' as const, ref: '', quote: '', question: '' };
  const spec = soundSpec(
    {
      actions: [{ ...base, items: [button], do: '검색' }],
      conditions: [{ view: 'b1i1', kind: '검색어', items: ['b1i1.2'], field: '회원' }],
      unique: [],
      waiting: [],
      choices: [],
      enter: true,
    },
    { b1i1: lookup.items },
    holds,
    new Set(['b1i1']),
    {}
  );
  const loans = make();
  const demo = {
    ...loans,
    screens: [
      ...loans.screens,
      { id: 'mine', unit: 'b1', menu: '회원', title: '내 대출', from: ['b1i1'] },
    ],
    items: { ...loans.items, b1i1: lookup.items },
    layout: { ...loans.layout, b1i1: lookup.layout },
    holds: {
      ...holds,
      forms: [...holds.forms, { view: 'b1i1', of: '대출', mode: '조회' as const }],
    },
    specs: { ...loans.specs, b1: spec },
  };
  const { tables, scripts } = paintDemo(demo);
  const { box, see, press, fill, said, rows } = await open(page, {
    ...demo,
    base: { ...demo.base, tables },
    scripts,
  });
  // 목록의 첫 행과 회원·상태가 같은 조회 시안에서 고치면 그 행이 바뀐다.
  await see('a1i3');
  await press('수정');
  await fill('회원', '바뀐서점');
  await press('저장하기');
  await see('a1i1');
  await expect(rows.nth(0)).toContainText('바뀐서점');
  await expect(rows).toHaveCount(2);
  await page.getByRole('button', { name: '내 대출' }).click();
  await fill('회원', '윤책방');
  await press('확인하기');
  await expect(box.getByText('윤책방')).toBeVisible();
  await expect(box.getByText('대출중')).toBeVisible();
  await fill('회원', '없는 사람');
  await box.getByRole('textbox', { name: '회원' }).press('Enter');
  await expect(said).toContainText('찾은 것이 없습니다');
});
test('취소하면 적던 값을 버리고 온 화면으로 돌아간다', async ({ page }) => {
  const { stage, press, fill, box, rows } = await open(page);
  await press('등록');
  await fill('회원', '적다 만 이름');
  await press('취소');
  await expect(stage.locator('#modal')).toBeHidden();
  await expect(rows).toHaveCount(2);
  await press('등록');
  await expect(box.getByRole('textbox', { name: '회원' })).toHaveValue('');
});
test('맨 아래로와 맨 위로는 화면의 끝과 처음을 보인다', async ({ page }) => {
  const long = view('a1i1', false, [
    [['제목', '대출 목록']],
    [
      ['버튼', '맨 아래로'],
      ['버튼', '맨 위로'],
    ],
    ...Array.from({ length: 60 }, (_, i): Cell[] => [['글', `${i + 1}째 줄`]]),
  ]);
  const base = make();
  const to = (n: number, go: '맨 아래로' | '맨 위로'): Action => ({
    ...act('a1i1', '검색', { do: go }),
    items: ['a1i1.' + n],
  });
  const demo = {
    ...base,
    screens: [{ id: 'loans', unit: 'a1', menu: '대출', title: '대출', from: ['a1i1'] }],
    items: { a1i1: long.items },
    layout: { a1i1: long.layout },
    holds: { lists: [], forms: [] },
    specs: { a1: { ...base.specs!.a1!, actions: [to(2, '맨 아래로'), to(3, '맨 위로')] } },
  };
  const { tables, scripts } = paintDemo(demo);
  const { stage, press } = await open(page, { ...demo, base: { ...base.base, tables }, scripts });
  await expect(stage.getByText('60째 줄')).not.toBeInViewport();
  await press('맨 아래로');
  await expect(stage.getByText('60째 줄')).toBeInViewport();
  await press('맨 위로');
  await expect(stage.getByRole('heading', { name: '대출 목록' })).toBeInViewport();
});
