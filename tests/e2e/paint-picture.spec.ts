import { expect, test, type Page } from '@playwright/test';
import type { Demo } from '../../src/features/demos/model/demo';
import { demoHtml } from '../../src/features/demos/model/demo-html';
import {
  placeMarks,
  type Box,
  type Marks,
  type ReadPicture,
} from '../../src/features/demos/model/drawn-view';
import { paintDemo } from '../../src/features/demos/model/paint-screen';
import { editDrawn, soundSpec, type Action } from '../../src/features/demos/model/screen-spec';
import type { Addition, Item } from '../../src/features/demos/model/source';
import { pressEverything } from '../../server/demo-check';

/**
 * 시안 그림을 그대로 화면으로 쓰는 시연. 가상의 도서 대출 시안을 실제로 그려 찍고,
 * 글자와 자리는 그 화면에서 재어 준다. AI와 글자 인식은 쓰지 않는다.
 */
const css = `body{margin:0;width:1000px;height:640px;position:relative;font:14px sans-serif;background:#eef3f8;color:#223}
nav{position:absolute;left:0;top:0;width:140px;height:640px;background:#345;color:#fff}nav i{display:block;padding:14px;font-style:normal}
main{position:absolute;left:160px;top:0;width:820px}h1{font-size:20px;margin:16px 0}
button{border:1px solid #06c;background:#06c;color:#fff;border-radius:14px;height:28px}
input{width:200px;height:30px;border:1px solid #89a;border-radius:4px;padding:0 8px;box-sizing:border-box}
table{width:800px;border-collapse:collapse;background:#fff;margin:12px 0;table-layout:fixed}td,th{height:40px;padding:0 10px;border-bottom:1px solid #ccd;text-align:left;font-weight:400}td button{background:#fff;color:#06c}
footer{position:absolute;left:0;top:600px;width:1000px;height:40px;background:#cde}`;
const row = (member: string, book: string, state: string) =>
  `<tr data-row><td><b data-t>${member}</b></td><td><b data-t>${book}</b></td><td><b data-t>${state}</b></td><td><button data-c="버튼" data-t>반납</button></td></tr>`;
const list = `<nav><i><b data-menu data-t>대출</b></i><i><b data-menu data-t>회원 관리</b></i></nav><main><h1><b data-title data-t>대출 목록</b></h1>
<b data-name data-t>회원</b> <input data-c="입력칸" data-hint value=""><button data-c="버튼" data-t>찾기</button> <button data-c="버튼" data-t>새 대출</button>
<p><b data-sample data-t>총 2건</b></p>
<table><tr><th><b data-t>회원</b></th><th><b data-t>도서</b></th><th><b data-t>상태</b></th><th><b data-t>관리</b></th></tr>${row('한서점', '바다', '대출중')}${row('윤책방', '숲', '연체')}</table>
<p><b data-t>연체되면 새로 빌릴 수 없습니다</b></p></main><footer><b data-t>도서관 안내 02-000-0000</b></footer>`;
const form = `<main><h1><b data-title data-t>새 대출</b></h1><p><b data-name data-t>회원</b> <input data-c="입력칸"></p><p><b data-name data-t>도서</b> <input data-c="입력칸"></p><button data-c="버튼" data-t>저장</button></main>`;

/** 시안을 그려 찍고, 글자 인식과 AI가 줄 답을 화면에서 잰 자리로 만든다. */
async function design(page: Page, view: string, html: string) {
  await page.setViewportSize({ width: 1000, height: 640 });
  await page.setContent(`<style>${css}b{font-weight:400}</style>${html}`);
  const image = (await page.screenshot()).toString('base64');
  const found = await page.evaluate(() => {
    const box = (e: Element): [number, number, number, number] => {
      const range = document.createRange();
      range.selectNodeContents(e);
      const r = e.matches('[data-t]') ? range.getBoundingClientRect() : e.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height];
    };
    const outer = (e: Element) => {
      const r = e.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height];
    };
    const texts = [...document.querySelectorAll('[data-t]')];
    const at = (e: Element | null | undefined) => (e ? [texts.indexOf(e)] : []);
    const all = (query: string) => [...document.querySelectorAll(query)];
    return {
      texts: texts.map((e) => ({ text: e.textContent!, box: box(e), words: [] })),
      menu: all('[data-menu]').flatMap(at),
      titles: all('[data-title]').map(at),
      sample: all('[data-sample]').flatMap(at),
      controls: all('[data-c]').map((e) => ({
        kind: (e as HTMLElement).dataset.c as '버튼',
        name: e.matches('input,select') ? at(e.previousElementSibling) : at(e),
        value: [],
        label: '',
        hint: false,
        on: e.hasAttribute('data-on'),
        every: false,
        box: outer(e),
      })),
      tables: all('table').map((t) => ({
        columns: [...t.querySelectorAll('th')].map((th) => {
          const r = th.getBoundingClientRect();
          return { name: at(th.querySelector('b')), label: '', left: r.left, right: r.right };
        }),
        rows: [...t.querySelectorAll('[data-row]')].map((tr) => {
          const r = tr.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom };
        }),
      })),
    };
  });
  const { texts, ...rest } = found;
  const read: ReadPicture = { width: 1000, pieces: [640], texts };
  const marks: Marks = { ...rest, popup: false, skip: [], pairs: [], bars: [], fixes: [] };
  return { image, ...placeMarks(view, read, marks, 1) };
}
async function make(page: Page, adds: Addition[] = [], second = form) {
  const views = {
    a1i1: await design(page, 'a1i1', list),
    a1i2: await design(page, 'a1i2', second),
  };
  const items = { a1i1: views.a1i1.items, a1i2: views.a1i2.items };
  const id = (view: keyof typeof items, kind: Item['kind'], text: string) =>
    items[view].find((x) => x.kind === kind && x.text === text)!.id;
  const act = (item: string, over: Partial<Action>): Action => ({
    items: [item],
    do: '검색',
    to: '',
    sets: [],
    basis: '이름',
    ref: '',
    quote: '',
    question: '',
    ...over,
  });
  const quote = '저장하면 상태는 대출중이고 반납을 누르면 상태는 반납됨이다';
  const holds = {
    lists: [
      {
        view: 'a1i1',
        of: '대출',
        items: items.a1i1.filter((x) => x.kind === '표의 열').map((x) => x.id),
      },
    ],
    forms: [{ view: 'a1i2', of: '대출', mode: '등록' as const }],
  };
  const spec = soundSpec(
    {
      actions: [
        act(id('a1i1', '버튼', '찾기'), {}),
        act(id('a1i1', '버튼', '새 대출'), { do: '화면 열기', to: 'a1i2' }),
        act(id('a1i1', '버튼', '반납'), {
          do: '값 바꾸기',
          sets: [{ field: '상태', value: '반납됨', ref: 'q1', quote }],
        }),
        act(id('a1i2', '버튼', '저장'), {
          do: '저장',
          to: 'a1i1',
          sets: [{ field: '상태', value: '대출중', ref: 'q1', quote }],
        }),
      ],
      conditions: [
        { view: 'a1i1', kind: '검색어', items: [id('a1i1', '입력칸', '회원')], field: '회원' },
      ],
      unique: [],
      waiting: [],
      choices: [],
      enter: true,
    },
    items,
    holds,
    new Set(['a1i1', 'a1i2']),
    { q1: quote }
  );
  const plan = {
    screens: [
      { id: 'loans', unit: 'a1', menu: '대출', title: '대출', from: ['a1i1', 'a1i2'] },
      { id: 'members', unit: 'a2', menu: '회원', title: '회원 관리', from: [] },
    ],
    notes: adds.length
      ? [
          {
            id: 'n1',
            refs: ['q1'],
            screens: ['loans'],
            status: '합의' as const,
            text: '비고를 둔다',
            topic: '',
            teams: [],
            talk: '',
            adds,
            shown: '없음' as const,
            reason: '',
          },
        ]
      : [],
    items,
    layout: { a1i1: views.a1i1.layout, a1i2: views.a1i2.layout },
    holds,
    specs: {
      a1: spec,
      a2: { ...spec, actions: [], conditions: [], questions: [] },
    },
  };
  const { tables, scripts } = paintDemo(plan);
  const demo: Demo = {
    ...plan,
    base: { tables, rules: [], css: '' },
    scripts,
    problems: [],
    unsure: [],
  };
  return { demo, images: { a1i1: views.a1i1.image, a1i2: views.a1i2.image }, quote };
}
async function open(page: Page, made: Awaited<ReturnType<typeof make>>) {
  await page.setViewportSize({ width: 1700, height: 1000 });
  const pictures = Object.fromEntries(
    Object.entries(made.images).map(([v, image]) => [v, ['data:image/png;base64,' + image]])
  );
  await page.setContent(
    demoHtml({
      title: '시연',
      label: '1차',
      demo: made.demo,
      products: { a1: '대출', a2: '대출' },
      pictures,
    })
  );
  const stage = page.frameLocator('#demo');
  const sheet = stage.locator('.sheet');
  await expect(sheet).toBeVisible();
  return {
    stage,
    sheet,
    rows: stage.locator('tbody tr'),
    press: (name: string) => stage.getByRole('button', { name, exact: true }).first().click(),
  };
}
/** 두 그림에서 눈에 띄게 다른 픽셀의 비율. b는 그림 안의 자리다. */
async function difference(page: Page, a: string, b: string, [ax, ay, w, h]: Box, by = ay, bx = ax) {
  const blank = await page.context().newPage();
  const rate = await blank.evaluate(
    async ({ a, b, ax, ay, w, h, by, bx }) => {
      const read = async (data: string, x: number, y: number) => {
        const image = new Image();
        image.src = 'data:image/png;base64,' + data;
        await image.decode();
        const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
        const paper = canvas.getContext('2d')!;
        paper.drawImage(image, -x, -y);
        return paper.getImageData(0, 0, w, h).data;
      };
      const [x, y] = [await read(a, ax, ay), await read(b, bx, by)];
      let off = 0;
      for (let i = 0; i < x.length; i += 4)
        if (
          Math.abs(x[i]! - y[i]!) +
            Math.abs(x[i + 1]! - y[i + 1]!) +
            Math.abs(x[i + 2]! - y[i + 2]!) >
          60
        )
          off++;
      return off / (w * h);
    },
    { a, b, ax, ay, w, h, by, bx }
  );
  await blank.close();
  return rate;
}
/** 그 자리에 있는 색의 수. */
async function colors(page: Page, image: string, ...boxes: Box[]) {
  const blank = await page.context().newPage();
  const count = await blank.evaluate(
    async ({ image, boxes }) => {
      const drawn = new Image();
      drawn.src = 'data:image/png;base64,' + image;
      await drawn.decode();
      const canvas = Object.assign(document.createElement('canvas'), {
        width: drawn.width,
        height: drawn.height,
      });
      const paper = canvas.getContext('2d')!;
      paper.drawImage(drawn, 0, 0);
      return new Set(
        boxes.flatMap((b) => [...new Uint32Array(paper.getImageData(...b).data.buffer)])
      ).size;
    },
    { image, boxes }
  );
  await blank.close();
  return count;
}
const shot = async (sheet: Awaited<ReturnType<typeof open>>['sheet']) =>
  (await sheet.screenshot()).toString('base64');

test('바뀐 것이 없으면 시안 그림과 똑같이 보이고, 모든 항목이 제자리에 있다', async ({ page }) => {
  const made = await make(page);
  const { sheet, stage } = await open(page, made);
  expect(await difference(page, made.images.a1i1, await shot(sheet), [0, 0, 1000, 640])).toBe(0);
  await expect(stage.getByRole('columnheader')).toHaveText(['회원', '도서', '상태', '관리']);
  const checked = await pressEverything(made.demo, new AbortController().signal, made.quote);
  expect(checked.problems).toEqual({});
});
test('등록하면 행이 늘어 아래가 밀려 내려가고, 바뀌지 않은 곳은 시안 그대로다', async ({
  page,
}) => {
  const made = await make(page);
  const { sheet, stage, rows, press } = await open(page, made);
  await press('새 대출');
  await stage.getByRole('textbox', { name: '회원' }).fill('문하늘');
  await stage.getByRole('textbox', { name: '도서' }).fill('산');
  await press('저장');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(2)).toContainText('문하늘');
  await expect(rows.nth(2)).toContainText('대출중');
  await expect(stage.getByText('총 3건')).toBeVisible();
  const after = await shot(sheet);
  // 위쪽(제목과 찾는 칸)과 왼쪽 메뉴는 그대로, 표 아래의 글과 바닥띠는 한 행만큼 내려간다.
  expect(await difference(page, made.images.a1i1, after, [0, 0, 1000, 90])).toBe(0);
  const moved = (await sheet.boundingBox())!.height - 640;
  expect(moved).toBeGreaterThan(30);
  expect(
    await difference(page, made.images.a1i1, after, [0, 500, 1000, 140], 500 + Math.round(moved))
  ).toBeLessThan(0.002);
  // 늘어난 자리에서도 왼쪽 메뉴의 바탕이 끊기지 않는다.
  const y = Math.round((await rows.nth(2).boundingBox())!.y - (await sheet.boundingBox())!.y) + 8;
  expect(await difference(page, made.images.a1i1, after, [0, 400, 100, 20], y)).toBe(0);
});
test('찾으면 맞는 행만 남고, 다시 비우면 시안 그림으로 돌아온다', async ({ page }) => {
  const made = await make(page);
  const { sheet, stage, rows, press } = await open(page, made);
  const find = stage.getByRole('textbox', { name: '회원' });
  await find.fill('윤책');
  await press('찾기');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('윤책방');
  await expect(stage.getByText('총 1건')).toBeVisible();
  await find.fill('');
  await press('찾기');
  await expect(rows).toHaveCount(2);
  await page.mouse.move(5, 900);
  await stage.locator('body').evaluate(() => (document.activeElement as HTMLElement)?.blur());
  expect(await difference(page, made.images.a1i1, await shot(sheet), [0, 0, 1000, 640])).toBe(0);
});
test('행 안의 버튼은 그 행만 바꾸고, 시안의 왼쪽 메뉴로 화면을 옮긴다', async ({ page }) => {
  const { stage, rows } = await open(page, await make(page));
  await rows.nth(1).getByRole('button', { name: '반납' }).click();
  await expect(rows.nth(1)).toContainText('반납됨');
  await expect(rows.nth(0)).toContainText('대출중');
  await stage.getByRole('link', { name: '회원 관리' }).click();
  await expect(page.locator('#nav [aria-current=true]')).toHaveText('회원 관리');
});
test('글로 더한 칸은 적는 칸 아래에, 더한 열은 있는 표에 들어가고 없앤 항목은 덮인다', async ({
  page,
}) => {
  const add = (kind: Item['kind'], text: string, places: string[], replaces = ''): Addition => ({
    kind,
    text,
    places,
    replaces,
    uses: [],
    quote: '비고',
  });
  const made = await make(page, [
    add('입력칸', '비고', ['a1i2']),
    add('표의 열', '비고', ['a1i1']),
    add('글', '', ['a1i1'], '연체되면 새로 빌릴 수 없습니다'),
  ]);
  const { sheet, stage, rows, press } = await open(page, made);
  await expect(stage.getByRole('columnheader')).toHaveText([
    '회원',
    '도서',
    '상태',
    '관리',
    '비고',
  ]);
  const at = made.demo.items.a1i1!.find((x) => x.text.startsWith('연체되면'))!.id;
  const [x, y, w, h] = made.demo.layout!.a1i1!.picture!.at[at]!.box.map(Math.round) as Box;
  const flat = await sheet.screenshot();
  expect(
    await difference(page, made.images.a1i1, flat.toString('base64'), [x, y, w, h])
  ).toBeGreaterThan(0.02);
  await press('새 대출');
  const [book, note, save] = await Promise.all(
    [
      stage.getByRole('textbox', { name: '도서' }),
      stage.getByRole('textbox', { name: '비고' }),
      stage.getByRole('button', { name: '저장' }),
    ].map(async (e) => (await e.boundingBox())!.y)
  );
  expect(note!).toBeGreaterThan(book!);
  expect(save!).toBeGreaterThan(note!);
  await stage.getByRole('textbox', { name: '비고' }).fill('급함');
  await press('저장');
  await expect(rows.nth(2)).toContainText('급함');
});

test('요청으로 고친 글자와 옮긴 버튼이 그림 위에 보이고, 원래 자리는 비고, 나머지는 시안 그대로다', async ({
  page,
}) => {
  const made = await make(page);
  const items = made.demo.items.a1i1!;
  const id = (text: string) => items.find((x) => x.text === text)!.id;
  const at = made.demo.layout!.a1i1!.picture!.at;
  const rule = at[id('연체되면 새로 빌릴 수 없습니다')]!.box.map(Math.round) as Box;
  const from = at[id('새 대출')]!.box.map(Math.round) as Box;
  const edited = editDrawn(
    { items: made.demo.items, layout: made.demo.layout! },
    {
      texts: [
        {
          item: id('연체되면 새로 빌릴 수 없습니다'),
          from: '연체되면 새로 빌릴 수 없습니다',
          to: '연체 불가',
        },
        { item: id('회원'), from: '회원', to: '고객' },
        { item: id('찾기'), from: '찾기', to: '조회' },
      ],
      places: [{ item: id('새 대출'), after: id('총 2건'), look: '보통' }],
    },
    '연체 불가로 줄이고 회원은 고객으로, 찾기는 조회로, 새 대출은 건수 옆으로'
  );
  const plan = { ...made.demo, ...edited };
  const { tables, scripts } = paintDemo({
    ...plan,
    layout: plan.layout,
    holds: plan.holds!,
    specs: plan.specs!,
  });
  const demo = { ...plan, base: { ...plan.base, tables }, scripts };
  const { sheet, stage, press } = await open(page, { ...made, demo });
  await expect(stage.getByText('연체 불가')).toBeVisible();
  await expect(stage.getByRole('textbox', { name: '고객' })).toBeVisible();
  const after = await shot(sheet);
  // 짧아진 글의 뒤쪽에 옛 글자가 남지 않고, 버튼이 있던 자리도 바탕색뿐이다.
  const flat = (box: Box) => colors(page, after, box);
  expect(await flat([rule[0] + 90, rule[1], rule[2] - 95, rule[3]])).toBe(1);
  expect(await flat([from[0] + 6, from[1] + 6, from[2] - 12, from[3] - 12])).toBe(1);
  // 비운 자리는 버튼의 색이 아니라 둘레의 색이고, 옮긴 버튼은 시안에 있던 모양 그대로다.
  const page0: Box = [500, 20, 10, 10];
  expect(await colors(page, after, [from[0] + 8, from[1] + 8, 4, 4], page0)).toBe(1);
  const there = (await stage.getByRole('button', { name: '새 대출' }).boundingBox())!;
  const paper = (await sheet.boundingBox())!;
  const spot = [there.x - paper.x, there.y - paper.y].map(Math.round) as [number, number];
  expect(await difference(page, made.images.a1i1, after, from, spot[1], spot[0])).toBeLessThan(
    0.02
  );
  // 글자만 고친 버튼은 둘레의 모양이 그대로다.
  const find = at[id('찾기')]!.box.map(Math.round) as Box;
  expect(await difference(page, made.images.a1i1, after, [find[0], find[1], 7, find[3]])).toBe(0);
  await expect(stage.getByRole('button', { name: '조회' })).toHaveText('조회');
  // 이름만 고친 칸은 테두리까지 시안 그대로다.
  const member = at[id('회원')]!.box.map(Math.round) as Box;
  expect(await difference(page, made.images.a1i1, after, member)).toBe(0);
  const total = (await stage.getByText('총 2건').boundingBox())!;
  const moved = (await stage.getByRole('button', { name: '새 대출' }).boundingBox())!;
  expect(moved.x).toBeGreaterThan(total.x + total.width);
  expect(Math.abs(moved.y + moved.height / 2 - total.y - total.height / 2)).toBeLessThan(3);
  expect(await difference(page, made.images.a1i1, after, [0, 170, 1000, 60])).toBe(0);
  await press('새 대출');
  await expect(stage.getByRole('button', { name: '저장' })).toBeVisible();
});

test('그림이 늦게 준비되어도, 다시 연 화면에 적던 글자를 지우지 않는다', async ({ page }) => {
  await page.addInitScript(() => {
    const decode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = async function (this: HTMLImageElement) {
      await new Promise((done) => setTimeout(done, 1500));
      return decode.call(this);
    };
  });
  const { stage, press, rows } = await open(page, await make(page));
  // 시안 상태를 고르면 앞에서 고른 것을 잊고 새로 연다. 처음 열 때의 그림은 아직 준비 중이다.
  const state = page.getByLabel('시안 상태');
  for (const view of ['a1i2', 'a1i1', 'a1i2']) await state.selectOption(view);
  const member = stage.getByRole('textbox', { name: '회원' });
  await member.fill('문하늘');
  await page.waitForTimeout(2500);
  await expect(member).toHaveValue('문하늘');
  await stage.getByRole('textbox', { name: '도서' }).fill('산');
  await press('저장');
  await expect(rows.nth(2)).toContainText('문하늘');
});

/** 값을 적는 행이 있는 표: 첫 행에 적고 추가를 누르면 아래에 쌓인다. */
const grid = `<main><h1><b data-title data-t>연체료 정하기</b></h1>
<table><tr><th><b data-t>구분</b></th><th><b data-t>금액</b></th><th><b data-t>적용</b></th><th><b data-t>관리</b></th></tr>
<tr data-row><td><select data-c="선택상자" style="width:120px;height:28px"></select></td><td><input data-c="입력칸"></td><td><input type="checkbox" data-c="체크박스" data-on checked style="width:18px;height:18px"></td><td><button data-c="버튼" data-t>추가</button></td></tr>
<tr data-row><td><b data-t>도서</b></td><td><b data-t>100원</b></td><td><b data-t>적용</b></td><td><button data-c="버튼" data-t>삭제</button></td></tr></table></main>`;
test('표 안의 적는 행은 진짜 칸이고, 적고 추가하면 그 값만 목록에 쌓인다', async ({ page }) => {
  const view = await design(page, 'a1i1', grid);
  const items = { a1i1: view.items };
  const id = (kind: Item['kind'], text: string) =>
    view.items.find((x) => x.kind === kind && x.text === text)!.id;
  const quote = '구분은 도서와 음반이다. 추가를 누르면 연체료 목록에 더한다';
  const holds = {
    lists: [
      {
        view: 'a1i1',
        of: '연체료',
        items: view.items.filter((x) => x.kind === '표의 열').map((x) => x.id),
      },
    ],
    forms: [{ view: 'a1i1', of: '연체료', mode: '등록' as const }],
  };
  const act = (item: string, does: Action['do']): Action => ({
    items: [item],
    do: does,
    to: '',
    sets: [],
    basis: '이름',
    ref: '',
    quote: '',
    question: '',
  });
  const spec = soundSpec(
    {
      actions: [act(id('버튼', '추가'), '저장'), act(id('버튼', '삭제'), '삭제')],
      conditions: [],
      unique: [],
      waiting: [],
      choices: [{ item: id('선택상자', '구분'), values: ['도서', '음반'], ref: 'q1' }],
      enter: false,
    },
    items,
    holds,
    new Set(['a1i1']),
    { q1: quote }
  );
  const plan = {
    screens: [{ id: 'fee', unit: 'a1', menu: '연체료', title: '연체료', from: ['a1i1'] }],
    notes: [],
    items,
    layout: { a1i1: view.layout },
    holds,
    specs: { a1: spec },
  };
  const { tables, scripts } = paintDemo(plan);
  const demo: Demo = {
    ...plan,
    base: { tables, rules: [], css: '' },
    scripts,
    problems: [],
    unsure: [],
  };
  const { sheet, stage, rows, press } = await open(page, {
    demo,
    images: { a1i1: view.image, a1i2: '' },
    quote,
  });
  expect(await difference(page, view.image, await shot(sheet), [160, 0, 820, 200])).toBe(0);
  await expect(rows).toHaveCount(2);
  await expect(stage.getByRole('checkbox')).toBeChecked();
  const checked = await pressEverything(demo, new AbortController().signal, quote);
  expect(checked.problems).toEqual({});
  await stage.getByRole('combobox', { name: '구분' }).selectOption('음반');
  await stage.getByRole('textbox', { name: '금액' }).fill('300원');
  await press('추가');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(2)).toContainText('음반');
  await expect(rows.nth(2)).toContainText('300원');
  await expect(stage.getByRole('textbox', { name: '금액' })).toHaveValue('');
  await rows.nth(1).getByRole('button', { name: '삭제' }).click();
  await expect(rows).toHaveCount(2);
  await expect(stage.getByText('100원')).toHaveCount(0);
});

test('작은 창에 더한 칸은 창 안에 놓이고, 다시 그린 표의 글자 크기는 시안과 비슷하다', async ({
  page,
}) => {
  const css = 'position:absolute;left:300px;top:40px;width:400px;height:300px;background:#fff';
  const inside = `<div style="position:absolute;inset:0;background:#999"><div style="${css}"><p style="margin:20px"><b data-name data-t>회원</b> <input data-c="입력칸"></p><p style="margin:20px"><button data-c="버튼" data-t>저장</button></p></div></div>`;
  const add = (kind: Item['kind'], places: string[]): Addition => ({
    kind,
    text: '비고',
    places,
    replaces: '',
    uses: [],
    quote: '비고',
  });
  const made = await make(page, [add('입력칸', ['a1i2']), add('표의 열', ['a1i1'])], inside);
  const { sheet, stage, press } = await open(page, made);
  // 글꼴이 달라도 글자가 차지하는 폭이 시안과 비슷해야 한다.
  const wide = await stage.getByRole('cell', { name: '한서점' }).evaluate((e) => {
    const range = document.createRange();
    range.selectNodeContents(e.firstChild!);
    return range.getBoundingClientRect().width;
  });
  const name = made.demo.items.a1i1!.find((x) => x.kind === '표의 열' && x.text === '회원')!;
  const drawn = (made.demo.layout!.a1i1!.picture!.at[name.id]!.box[2] / 2) * 3;
  expect(Math.abs(wide / drawn - 1)).toBeLessThan(0.08);
  await press('새 대출');
  const paper = (await sheet.boundingBox())!;
  const note = (await stage.getByRole('textbox', { name: '비고' }).boundingBox())!;
  const member = (await stage.getByRole('textbox', { name: '회원' }).boundingBox())!;
  expect(note.x).toBeGreaterThanOrEqual(member.x - 60);
  expect(note.x + note.width).toBeLessThan(paper.x + 700);
  // 창 밖의 바탕은 더한 줄에서도 끊기지 않는다.
  const y = Math.round(note.y - paper.y);
  const outside = await shot(sheet);
  expect(await colors(page, outside, [285, y, 10, 20], [200, 20, 10, 10], [710, y, 10, 20])).toBe(
    1
  );
});

test('더한 버튼은 칸이 좁아도 서로 겹치지 않고, 적는 칸이 없으면 표 머리의 위에 놓인다', async ({
  page,
}) => {
  const add = (text: string): Addition => ({
    kind: '버튼',
    text,
    places: ['a1i2'],
    replaces: '',
    uses: [],
    quote: text,
  });
  const names = ['맨 처음 대출로 이동', '맨 마지막 대출로 이동'];
  const narrow = `<main><h1><b data-title data-t>새 대출</b></h1><p><b data-name data-t>회원</b> <input data-c="입력칸" style="width:60px"></p><button data-c="버튼" data-t>저장</button></main>`;
  const only = `<main><h1><b data-title data-t>새 대출</b></h1><button data-c="버튼" data-t>저장</button><button data-c="버튼" data-t style="position:relative;left:600px;top:3.5px">닫기</button>
<table style="width:500px"><tr style="background:#ccd"><th style="height:70px"><b data-t>구분</b></th><th><b data-t>금액</b></th></tr><tr data-row><td><b data-t>도서</b></td><td><b data-t>100원</b></td></tr></table></main>`;
  // 표 위에 아무것도 없는 시안에서도 자리를 잃지 않는다.
  const bare = only.replace(/<main>(<h1>.*?<\/button>)(.*)<\/main>/s, '<main>$2$1</main>');
  const alone = await open(page, await make(page, names.map(add), bare));
  await alone.press('새 대출');
  await expect(alone.stage.getByRole('button', { name: names[0]! })).toBeInViewport();
  for (const second of [narrow, only]) {
    const { sheet, stage, press } = await open(page, await make(page, names.map(add), second));
    await press('새 대출');
    const boxes = [];
    for (const name of names) {
      const button = stage.getByRole('button', { name });
      // 글자가 버튼 밖으로 넘치지 않는다.
      expect(await button.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
      boxes.push((await button.boundingBox())!);
    }
    const [a, b] = boxes as [(typeof boxes)[0], (typeof boxes)[0]];
    expect(b.x >= a.x + a.width || b.y >= a.y + a.height).toBe(true);
    // 더한 줄의 위아래는 시안의 바탕이고, 표 머리의 색이 끼어들지 않는다.
    const paper = (await sheet.boundingBox())!;
    const beside: Box = [
      Math.round(Math.max(a.x + a.width, b.x + b.width) - paper.x) + 20,
      Math.round(a.y - paper.y) - 2,
      10,
      Math.round(b.y + b.height - a.y) + 4,
    ];
    const image = await shot(sheet);
    expect(await colors(page, image, beside, [500, 5, 10, 5])).toBe(1);
    // 표 옆에 조금 더 내려온 버튼이 있어도 그 버튼이 아래로 늘어나지 않는다.
    if (second !== only) continue;
    const close = (await stage.getByRole('button', { name: '닫기' }).boundingBox())!;
    const under = [close.x - paper.x + 14, close.y + close.height - paper.y + 2].map(Math.round);
    expect(await colors(page, image, [under[0]!, under[1]!, 6, 20], [500, 5, 10, 5])).toBe(1);
  }
});
