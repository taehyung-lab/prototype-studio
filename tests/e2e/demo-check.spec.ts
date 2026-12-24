import { expect, test } from '@playwright/test';
import { pressEverything } from '../../server/demo-check';
import type { Demo } from '../../src/features/demos/model/demo';

/** 버튼 검사기가 망가진 시연을 실제로 잡는지 본다. 정상본은 통과하고 사본은 하나씩만 다르다. */
const good = `
Demo.screen('list',(el)=>{el.innerHTML='<h1>예약 목록</h1><button class="add">등록</button><button class="open">상세</button><button>초기화</button>';
  el.querySelector('.add').onclick=()=>Demo.modal('<button class="save">저장</button>',(box,close)=>{
    box.querySelector('.save').onclick=()=>{Demo.db.bookings.push({id:Demo.nextId('bookings'),price:String(Demo.rules.price(10))});close();Demo.redraw()}});
  el.querySelector('.open').onclick=()=>Demo.go('detail',{id:'b1'})});
Demo.screen('detail',(el,ctx)=>{const b=Demo.db.bookings.find(x=>x.id===ctx.id)??Demo.db.bookings[0];el.innerHTML='<h1>예약 상세</h1>'+Demo.esc(b.price)+'<button>닫기</button><button>인쇄</button><button>취소</button>'});`;
const demo = (script: string, code = '(db,x)=>x*2'): Demo => ({
  screens: ['list', 'detail'].map((id) => ({
    id,
    unit: 'a1',
    menu: '예약',
    title: id,
    from: ['a1i1', 'a1i2'],
  })),
  base: {
    css: '',
    tables: [
      {
        name: 'bookings',
        note: '',
        columns: [
          { name: 'id', values: '' },
          { name: 'price', values: '' },
        ],
        rows: [['b1', '10']],
      },
    ],
    rules: [
      {
        name: 'price',
        meaning: '',
        refs: [],
        quote: '',
        code,
        examples: [{ args: '[10]', expected: '20' }],
      },
    ],
  },
  notes: [],
  items: {},
  problems: [],
  unsure: [],
  scripts: { a1: script },
});
const run = async (d: Demo) => (await pressEverything(d, new AbortController().signal)).problems;
const cases: [string, string, string, string][] = [
  ['팝업 안에서만 나는 오류', 'close();Demo.redraw()', 'nothing.here=1', '등록 > 저장'],
  ['공통 자료에 없는 열에 저장', ',price:String', ',cost:String', 'bookings.cost'],
  ['없는 화면으로 이동', "Demo.go('detail'", "Demo.go('detial'", 'detial'],
  ['바로 열면 그리지 못하는 화면', '??Demo.db.bookings[0]', '', '그리지 못함'],
  ['화면 코드가 없음', "Demo.screen('detail'", "Demo.screen('other'", '화면 코드가 없음'],
];
test('정상 시연은 통과한다', async () => {
  expect(await run(demo(good))).toEqual({});
});
for (const [name, from, to, found] of cases)
  test('잡아낸다: ' + name, async () => {
    expect(good.split(from)).toHaveLength(2);
    expect(JSON.stringify((await run(demo(good.replace(from, () => to)))).a1)).toContain(found);
  });
/** 시안 두 장(목록, 등록 팝업)을 상태로 가진 화면. 어떤 업무든 같은 기준인지 보려고 도서 대출로 쓴다. */
const drawn = `Demo.screen('loans',(el,ctx)=>{
  el.innerHTML='<h1>대출 목록</h1><label>회원 이름<input data-from="b1i1.2"></label><button class="open" data-from="b1i1.3">대출 등록</button><table><tr><th data-from="b1i1.4">반납일</th></tr><tr><td>2026-01-02</td></tr></table>';
  const open=()=>Demo.modal('<h2>대출 등록</h2><input aria-label="도서명" data-from="b1i2.2"><button data-from="b1i2.3">저장</button>',(box,close)=>{
    box.querySelector('button').onclick=()=>{Demo.db.bookings.push({id:Demo.nextId('bookings'),price:box.querySelector('input').value});close();Demo.redraw()}});
  el.querySelector('.open').onclick=()=>Demo.go('loans',{view:'b1i2'});
  if(ctx.view==='b1i2')open()});`;
const list = (view: string, all: [string, string][]) =>
  all.map(([kind, text], i) => ({ id: `${view}.${i + 1}`, kind, text, value: '', sample: false }));
const loans = (code: string): Demo => ({
  ...demo(code),
  screens: [{ id: 'loans', unit: 'a1', menu: '대출', title: '목록', from: ['b1i1', 'b1i2'] }],
  items: {
    b1i1: list('b1i1', [
      ['제목', '대출 목록'],
      ['입력칸', '회원 이름'],
      ['버튼', '대출 등록'],
      ['표의 열', '반납일'],
    ]),
    b1i2: list('b1i2', [
      ['제목', '대출 등록'],
      ['입력칸', '도서명'],
      ['버튼', '저장'],
    ]),
  } as Demo['items'],
});
test('시안의 두 상태가 모두 그대로면 통과한다', async () => {
  expect(await run(loans(drawn))).toEqual({});
});
const added = '<h1>대출 목록</h1>';
for (const [name, from, to, found] of [
  ['시안에 없는 칸', added, added + '<input aria-label="표지 그림">', '표지 그림'],
  ['시안에 없는 안내 글', added, added + '<p>연체료가 부과됩니다</p>', '연체료가'],
  ['빠진 칸', '<label>회원 이름<input data-from="b1i1.2"></label>', '', '회원 이름'],
  [
    '팝업 시안에서 빠진 칸',
    '<input aria-label="도서명" data-from="b1i2.2">',
    '',
    'b1i2: 빠진 항목',
  ],
  ['열지 않는 상태', "if(ctx.view==='b1i2')open()", '', 'b1i2: 빠진 항목'],
])
  test('잡아낸다: ' + name, async () => {
    expect(drawn.split(from!)).toHaveLength(2);
    expect(JSON.stringify((await run(loans(drawn.replace(from!, () => to!)))).a1)).toContain(found);
  });
test('한 상태를 그리지 못하면 어느 시안의 어느 코드인지 알리고, 빠진 항목을 늘어놓지 않는다', async () => {
  const broken = drawn.replace("if(ctx.view==='b1i2')open()", "if(ctx.view==='b1i2')nothing.id");
  const found = (await run(loans(broken))).a1!;
  expect(found.join()).not.toContain('빠진 항목');
  expect(found[0]).toContain('b1i2');
  expect(found[0]).toContain('nothing.id');
});
test('잡아낸다: 계산 예와 다른 공통 규칙과 읽을 수 없는 규칙', async () => {
  expect(JSON.stringify((await run(demo(good, '(db,x)=>x'))).rules)).toContain('적힌 예는 20');
  expect(JSON.stringify((await run(demo(good, '(db,x)=>'))).rules)).toContain('price');
});
test('화면 코드는 외부로 통신하거나 바깥 문서를 읽지 못한다', async ({ page }) => {
  const { demoHtml } = await import('../../src/features/demos/model/demo-html');
  const sent: string[] = [];
  await page.route('https://outside.test/**', (r) => (sent.push(r.request().url()), r.abort()));
  const script =
    good +
    `
    try{parent.document.title}catch{Demo.context.parentClosed=true}
    fetch('https://outside.test/a').catch(()=>{});new Image().src='https://outside.test/b';
    Demo.screen('list',el=>{el.textContent='막힘 '+Demo.context.parentClosed});`;
  await page.setContent(
    demoHtml({
      title: '</script><b>제목',
      label: '1차',
      demo: demo(script),
      products: { a1: '예약' },
    })
  );
  await expect(page.frameLocator('#demo').getByText('막힘 true')).toBeVisible();
  await page.waitForTimeout(300);
  expect(sent).toEqual([]);
  await expect(page.locator('header b')).toContainText('</script><b>제목');
});
