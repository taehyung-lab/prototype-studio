import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { layoutHtml } from '../src/features/workshop/model/layout-html';
import type { Layout } from '../src/features/workshop/model/ai-schema';
import { operationCases, type OperationResult } from '../src/features/workshop/model/work-rules';
import { bookingLayout } from '../tests/e2e/booking-demo-data';

// 내려받는 시연 문서를 그대로 열어 실행 코드를 돌린다. 실제 브라우저 조작은 tests/e2e/booking-demo.spec.ts가 본다.
function run(html: string) {
  const { window } = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true });
  window.scrollTo = () => {};
  const document = window.document;
  const $ = <T extends HTMLElement>(id: string) => document.getElementById('work-' + id) as T;
  const set = (id: string, value: string) => {
    const el = $<HTMLInputElement>(id);
    el.value = value;
    el.dispatchEvent(new window.Event('change', { bubbles: true }));
  };
  const rows = (table = 'bookings') =>
    Array.from(
      $<HTMLTableElement>(table + '-table').tBodies[0]!.rows,
      (r) => r.cells[0]!.textContent
    );
  const find = (by: string, query: string) => {
    set('bookings-by', by);
    set('bookings-query', query);
    $('bookings-find').click();
    return rows();
  };
  const book = (values: Record<string, string>) => {
    for (const [id, value] of Object.entries(values)) set('bookings-field-' + id, value);
    $('bookings-save').click();
    return $('bookings-register-error').textContent;
  };
  const operate = (layout: Layout) =>
    new Promise<OperationResult[]>((done) => {
      window.addEventListener('message', (e: MessageEvent) => {
        if (e.data.operated) done(e.data.operated);
      });
      // jsdom의 postMessage는 보낸 창을 채우지 않아 같은 창에서 온 것으로 직접 만든다.
      window.dispatchEvent(
        new window.MessageEvent('message', {
          data: { operate: operationCases(layout.work!) },
          source: window as unknown as Window,
        })
      );
    });
  return { window, document, $, set, rows, find, book, operate };
}
const open = (change: (l: Layout) => void = () => {}) => {
  const layout = bookingLayout();
  change(layout);
  return run(layoutHtml(layout, 'none'));
};
const seat = {
  show: '별빛 정원',
  round: '1회차 10/01 19:00',
  seat: '1층 A9',
  name: '한구름',
  state: '결제 완료',
};
const second = '2회차 10/02 19:00';

describe('예매 목록 실행 코드', () => {
  it('검색어마다 다른 결과를 보여 주고 조건이 없으면 조회하지 않는다', () => {
    const demo = open();
    expect(demo.find('', 'A-1001')).toHaveLength(4);
    expect(demo.$('bookings-search-error').textContent).toContain('검색 조건');
    expect(demo.find('no', 'A-1001')).toEqual(['A-1001']);
    expect(demo.$('bookings-search-error').hidden).toBe(true);
    expect(demo.find('no', 'b-2003')).toEqual(['B-2003']);
    expect(demo.find('no', 'A-1001; B-2003；')).toEqual(['A-1001', 'B-2003']);
    expect(demo.find('name', '하늘')).toEqual(['A-1001', 'B-2004']);
    expect(demo.find('no', '없음')).toEqual([]);
    expect(demo.$('bookings-empty').hidden).toBe(false);
    demo.$('bookings-clear').click();
    expect(demo.rows()).toHaveLength(4);
  });
  it('같은 회차의 같은 좌석은 표기가 달라도 막고 다른 회차에는 등록한다', () => {
    const demo = open();
    expect(demo.book({ ...seat, seat: ' 1층a1' })).toContain('이미 예매된 좌석');
    expect(demo.rows()).toHaveLength(4);
    expect(demo.book({ round: second })).toBe('');
    expect(demo.rows()).toEqual(['A-1001', 'A-1002', 'B-2003', 'B-2004', 'B-2005']);
    // 방금 등록한 건도 다음 등록의 중복 대상이다.
    expect(demo.book({ ...seat, round: second, seat: '1층 A1' })).toContain('B-2005');
  });
  it('등록한 건을 목록에서 다시 열면 상세가 같은 값을 보여 준다', () => {
    const demo = open();
    demo.book(seat);
    const facts = () => Array.from(demo.document.querySelectorAll('dd'), (el) => el.textContent);
    const saved = ['B-2005', seat.show, seat.round, seat.seat, seat.name, seat.state, '-'];
    expect(facts()).toEqual(saved);
    demo.document.querySelector<HTMLElement>('#work-bookings-row-1 button')!.click();
    expect(facts()[0]).toBe('A-1001');
    demo.document.querySelector<HTMLElement>('#work-bookings-row-5 button')!.click();
    expect(facts()).toEqual(saved);
    expect(demo.document.querySelector<HTMLElement>('dd')!.dataset.mask).toBe('•••');
  });
  it('공연을 고르면 그 공연의 회차만 남고, 다른 표와 등록란에도 이어진다', () => {
    const demo = open();
    demo.set('pick-show', '별빛 정원');
    demo.set('pick-round', second);
    expect(demo.rows()).toEqual(['B-2003']);
    expect(demo.rows('reissues')).toEqual([]);
    expect(demo.$<HTMLSelectElement>('bookings-field-round').value).toBe(second);
    demo.set('pick-show', '바다의 노래');
    expect(demo.$<HTMLSelectElement>('pick-round').value).toBe('');
    expect(demo.rows()).toEqual(['B-2004']);
    // 고른 공연 밖에 등록하면 새 건이 보이도록 선택을 옮기고 알린다.
    expect(demo.book(seat)).toBe('');
    expect(demo.rows()).toContain('B-2005');
    expect(demo.$<HTMLSelectElement>('pick-show').value).toBe('별빛 정원');
    expect(demo.document.querySelector('[data-detail] .work-notice')!.textContent).toContain(
      '바꿨습니다'
    );
  });
  it.each([
    // 날짜와 순번을 이은 번호는 Number로 셀 수 있는 자릿수를 넘는다.
    ['B-20261222000000000', 'B-20261222000000001', 'B-20261222000000002'],
    ['B-99999999999999999', 'B-100000000000000000', 'B-100000000000000001'],
    ['B-00000000000002009', 'B-00000000000002010', 'B-00000000000002011'],
  ])('%s 다음 번호를 겹치지 않게 정확히 잇는다', async (last, first, second) => {
    const change = (l: Layout) => (l.work!.tables[0]!.rows[3]![0] = last);
    const demo = open(change);
    demo.book({ ...seat, seat: 'C21' });
    demo.book({ ...seat, seat: 'C22' });
    expect(demo.rows().slice(3)).toEqual([last, first, second]);
    // 조작 확인의 기대값도 같은 번호를 계산해야 한다.
    const layout = bookingLayout();
    change(layout);
    const saved = operationCases(layout.work!).find((c) => c.name.startsWith('등록한 건'))!;
    expect(saved.expect.detail![0]).toBe(first);
    expect((await open(change).operate(layout)).filter((r) => !r.ok)).toEqual([]);
  });
  it('필수 입력을 빠뜨리면 그 칸을 알리고 등록하지 않는다', () => {
    const demo = open();
    expect(demo.book({ ...seat, name: '  ' })).toContain('예매자');
    expect(demo.$('bookings-field-name').getAttribute('aria-invalid')).toBe('true');
    expect(demo.rows()).toHaveLength(4);
  });
  it('중복 규칙이 없는 이력은 같은 예매의 두 건을 모두 보여 준다', () => {
    expect(open().rows('reissues')).toEqual(['A-1001', 'A-1001']);
  });
  it('한글 조합 중의 Enter는 검색하지 않는다', () => {
    const demo = open();
    demo.set('bookings-by', 'name');
    demo.set('bookings-query', '하늘');
    const enter = (isComposing: boolean) =>
      demo
        .$('bookings-query')
        .dispatchEvent(
          new demo.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing })
        );
    enter(true);
    expect(demo.rows()).toHaveLength(4);
    enter(false);
    expect(demo.rows()).toHaveLength(2);
  });
});

describe('조작 확인', () => {
  it('정상 시연은 모든 조작이 통과하고, 확인한 뒤 처음 상태로 돌아간다', async () => {
    const demo = open();
    const results = await demo.operate(bookingLayout());
    expect(results.filter((r) => !r.ok)).toEqual([]);
    expect(results.length).toBeGreaterThan(10);
    expect(demo.rows()).toHaveLength(4);
  });
  it.each<[string, string, string, RegExp]>([
    ['항상 같은 결과', '&&matches(t,row.cells)', '', /검색/],
    ['여러 건을 한 검색어로 봄', ".split(';')", ".split('#')", /여러 건/],
    [
      '회차를 보지 않고 막음',
      'rule.columns.every(id=>',
      "rule.columns.every(id=>id==='round'||",
      /다른 공연·회차/,
    ],
    ['중복을 막지 않음', 'if(same)return', 'if(false)return', /막기/],
    ['등록한 건을 저장하지 않음', 'state.rows.push(row)', '', /등록한 건/],
    [
      '화면을 옮기면 선택을 지움',
      'open(detail)',
      "picks().forEach(p=>p.value='');drawAll();open(detail)",
      /유지/,
    ],
    ['Enter가 동작하지 않음', "e.key!=='Enter'", "e.key!=='F9'", /Enter/],
  ])('%s으로 망가뜨린 시연은 통과하지 못한다', async (_, from, to, name) => {
    const layout = bookingLayout();
    const html = layoutHtml(layout, 'none');
    expect(html).toContain(from);
    const results = await run(html.replace(from, () => to)).operate(layout);
    const failed = operationCases(layout.work!).filter(
      (c) => !results.find((r) => r.id === c.id)!.ok
    );
    expect(failed.map((c) => c.name).join()).toMatch(name);
  });
});
