import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { bookingLayout, bookingPoints } from '../../../../tests/e2e/booking-demo-data';
import { layout, layoutResponse, type Layout } from './ai-schema';
import { demoCall } from './ai-work';
import { compareDemos, diffLines, hasDifference, requestOutcomes } from './demo-diff';
import { coverageRows, coverageSummary } from './demo-coverage';
import { layoutHtml } from './layout-html';
import { makeMeeting, version, type Meeting, type Version } from './meeting';
import { editLabels, preparePresentation } from './presentation';
import { requirementLinks, unknownKeys } from './requirements';
import { emptyDraft } from './revision';
import { operationCases, searchRows } from './work-rules';

const meeting = (): Meeting => ({
  ...makeMeeting('가상 예매', '2026-01-01', [{ name: '회의', body: '예매 조회\n예매 등록' }]),
  points: bookingPoints.map((p) => ({ ...p })),
});
const demo = (change: (l: Layout) => void = () => {}): Version => {
  const next = bookingLayout();
  change(next);
  return { ...version(meeting(), '', 'check', false), layout: next };
};
const bookings = (l: Layout) => l.work!.tables[0]!;
const open = (change: (l: Layout) => void) => () => layoutHtml(demo(change).layout!, 'none');

describe('응답 형식', () => {
  it('AI에 보내는 형식은 모든 값을 필수로 두고, 저장된 이전 시연은 새 값 없이도 읽는다', () => {
    const check = (node: unknown): void => {
      if (!node || typeof node !== 'object') return;
      const { properties, required, additionalProperties } = node as Record<string, unknown>;
      if (properties) {
        expect([...(required as string[])].sort()).toEqual(Object.keys(properties).sort());
        expect(additionalProperties).toBe(false);
      }
      Object.values(node).forEach(check);
    };
    const sent = z.toJSONSchema(layoutResponse) as { properties: object };
    check(sent);
    expect(Object.keys(sent.properties)).toContain('work');
    const { summary, html, css } = bookingLayout();
    expect(layout.parse({ summary, html, css })).toEqual({ summary, html, css });
    expect(layoutResponse.parse(bookingLayout())).toEqual(bookingLayout());
  });
  it('업무가 여러 개면 목록도 그만큼 받고, AI가 자료를 먼저 정한 뒤 자리를 놓게 한다', () => {
    const many = bookingLayout();
    const names = Array.from({ length: 9 }, (_, i) => 'list' + i);
    many.work = {
      context: [],
      contextPoints: [],
      tables: names.map((id) => ({
        ...bookings(bookingLayout()),
        id,
        search: null,
        register: null,
        unique: [],
      })),
    };
    many.html = names
      .map((id) => `<section data-screen="${id}"><div data-list="${id}"></div></section>`)
      .join('');
    const read = layoutResponse.parse(many);
    expect(read.work!.tables).toHaveLength(9);
    // 자리를 먼저 쓰면 자료 수를 넘겨 놓을 수 있다. 형식의 순서가 AI가 쓰는 순서다.
    const order = Object.keys(z.toJSONSchema(layoutResponse).properties!);
    expect(order.indexOf('work')).toBeLessThan(order.indexOf('html'));
  });
  it.each<[string, (l: Layout) => void, RegExp]>([
    ['행의 칸 수가 다름', (l) => bookings(l).rows[0]!.pop(), /칸 수/],
    ['없는 열로 검색', (l) => (bookings(l).search!.columns = ['ghost']), /ghost/],
    [
      '목록을 놓을 자리가 없음',
      (l) => (l.html = l.html.replace(' data-list="bookings"', '')),
      /목록/,
    ],
    [
      '등록할 자리가 없음',
      (l) => (l.html = l.html.replace(' data-register="bookings"', '')),
      /등록/,
    ],
    [
      '공통 선택을 놓을 자리가 없음',
      (l) => (l.html = l.html.replace(' data-context="all"', '')),
      /공통/,
    ],
    ['처음부터 중복 규칙을 어긴 자료', (l) => (bookings(l).rows[1]![3] = '1층 a1 '), /중복/],
    ['선택지에 없는 값', (l) => (bookings(l).rows[1]![5] = '없는 상태'), /선택지/],
    ['번호를 이어 붙일 수 없는 자동 번호', (l) => (bookings(l).rows[1]![0] = '번호'), /자동/],
    ['스크립트', (l) => (l.html += '<script>1</script>'), /허용/],
  ])('%s인 응답은 이유를 알리고 받지 않는다', (_, change, reason) => {
    expect(open(change)).toThrow(reason);
  });
  it('이력에 중복 금지를 걸어 같은 예매의 두 건을 막는 응답은 받지 않는다', () => {
    expect(
      open((l) => {
        l.work!.tables[1]!.unique = [
          { columns: ['no'], message: '중복', assumed: false, points: [] },
        ];
      })
    ).toThrow(/중복/);
  });
  it('자료 속 태그는 코드가 되지 않는다', () => {
    const html = layoutHtml(
      demo((l) => (bookings(l).rows[0]![4] = '</script><img src=x>')).layout!,
      'none'
    );
    expect(html).not.toContain('</script><img');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelectorAll('script')).toHaveLength(1);
    expect(doc.querySelector('img')).toBeNull();
  });
});

describe('AI 응답을 버전으로 바꾸기', () => {
  const read = (m: Meeting, change: (l: Layout) => void = () => {}) =>
    demoCall(m, emptyDraft, true).read(demo(change).layout);
  it('요구사항을 검색·등록·중복 규칙의 위치와 연결한다', () => {
    const links = requirementLinks(read(meeting()));
    for (const id of ['R1', 'R2', 'R3', 'R4', 'R6'])
      expect(links.get(id)?.length).toBeGreaterThan(0);
    expect(links.has('R5')).toBe(false);
  });
  it('없는 요구사항을 규칙이나 미지원에 쓰면 받지 않는다', () => {
    expect(() => read(meeting(), (l) => (bookings(l).search!.points = ['R9']))).toThrow(/R9/);
    expect(() => read(meeting(), (l) => (l.unsupported![0]!.point = 'R8'))).toThrow(/R8/);
    expect(unknownKeys(demo(), meeting().points)).toEqual([]);
  });
  it('합의하지 않은 중복 규칙은 AI가 아니라고 해도 가정으로 표시한다', () => {
    const assumed = (m: Meeting, change?: (l: Layout) => void) =>
      bookings(read(m, change).layout!).unique[0]!.assumed;
    expect(assumed(meeting())).toBe(false);
    expect(assumed(meeting(), (l) => (bookings(l).unique[0]!.points = []))).toBe(true);
    const direction = meeting();
    direction.points[2]!.status = '방향만 합의';
    expect(assumed(direction)).toBe(true);
  });
  it('수정할 때 실행 코드가 섞인 HTML 대신 구성과 규칙을 보낸다', () => {
    const m = meeting();
    m.versions = [read(m)];
    const { base } = demoCall(m, emptyDraft, true).input as { base: Record<string, unknown> };
    expect(base.layout).toMatchObject({
      work: { tables: [{ id: 'bookings' }, { id: 'reissues' }] },
    });
    expect(JSON.stringify(base)).not.toContain('addEventListener');
  });
});

describe('업무 규칙에서 만든 조작 확인', () => {
  it('부분·여러 건·없는 값의 기대 결과를 자료에서 계산한다', () => {
    const t = bookings(bookingLayout());
    const found = (query: string, by = 'no') => searchRows(t, by, query).map((r) => r[0]);
    expect(found('1001')).toEqual(['A-1001']);
    expect(found('a-1001 ； B-2003')).toEqual(['A-1001', 'B-2003']);
    expect(found('A-1')).toEqual(['A-1001', 'A-1002']);
    expect(found('Z')).toEqual([]);
    expect(searchRows({ ...t, search: { ...t.search!, match: '일치' } }, 'no', 'A-1')).toEqual([]);
  });
  it('요구사항마다 검색·등록·중복·유지를 확인할 조작이 있고, 다른 회차 허용도 있다', () => {
    const cases = operationCases(bookingLayout().work!);
    const names = (point: string) =>
      cases.filter((c) => c.points.includes(point)).map((c) => c.name);
    expect(names('R1').join()).toMatch(/한 건.*여러 건.*일부.*없는.*조건/);
    expect(names('R3')).toEqual([
      expect.stringContaining('막기'),
      expect.stringContaining('다른 공연·회차'),
    ]);
    expect(names('R2').join()).toContain('등록');
    expect(names('R6').join()).toContain('유지');
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
  });
  it('원문·위치·조작을 따로 세고 미지원과 미확인을 조작 통과로 세지 않는다', () => {
    const v = demo();
    const cases = operationCases(v.layout!.work!);
    const passed = cases.map((c) => ({
      id: c.id,
      ok: c.points.includes('R3') ? false : true,
      actual: '',
    }));
    const rows = coverageRows(v, [], passed);
    const state = (id: string) => rows.find((r) => r.id === id)!.operation;
    expect(state('R1')).toBe('조작 확인');
    expect(state('R3')).toBe('조작 실패');
    expect(state('R5')).toBe('미지원');
    expect(coverageSummary(rows)).toBe(
      '시연 대상 6개 · 원문 연결 0/6 · 화면 위치 5/6 · 조작 확인 4/6 · 조작 실패 1 · 미지원 1'
    );
    expect(coverageRows(v, [], undefined).find((r) => r.id === 'R1')!.operation).toBe('확인 중');
    // 규칙 없이 화면만 있는 이전 시연은 자동으로 확인하지 않는다.
    const old = {
      ...v,
      layout: {
        summary: 'a',
        css: '',
        html: '<section data-screen="a"><button data-point="R1" data-set="a=b">조회</button></section>',
      },
    };
    expect(coverageRows(old, [], []).find((r) => r.id === 'R1')!.operation).toBe('조작 미확인');
  });
});

describe('버전 비교', () => {
  const lines = (change: (l: Layout) => void) =>
    diffLines(compareDemos(demo(), demo(change))).join('\n');
  it.each<[string, (l: Layout) => void, RegExp]>([
    [
      '여러 건 검색을 뺌',
      (l) => (bookings(l).search!.multiple = false),
      /^예매 목록 · 업무 규칙.*여러 건.*‘A-1001;A-1002’ 2건 → 0건/,
    ],
    ['부분 검색을 일치로', (l) => (bookings(l).search!.match = '일치'), /부분 일치.*전체 일치/],
    ['조건 필수를 뺌', (l) => (bookings(l).search!.required = false), /조건 필수/],
    [
      '회차를 중복 범위에서 뺌',
      (l) => (bookings(l).unique[0]!.columns = ['show', 'seat']),
      /공연·회차·좌석.*공연·좌석/,
    ],
    ['중복 규칙을 지움', (l) => (bookings(l).unique = []), /중복/],
    [
      '등록을 없앰',
      (l) => {
        bookings(l).register = null;
        l.html = l.html.replace(' data-register="bookings"', '');
      },
      /등록/,
    ],
    ['가상 자료를 바꿈', (l) => (bookings(l).rows[1]![4] = '최파도'), /자료/],
    ['공통 선택에서 회차를 뺌', (l) => l.work!.context.pop(), /공통 선택/],
    ['미지원 표시를 지움', (l) => (l.unsupported = []), /미지원/],
  ])('%s: 업무 규칙이 달라진 것을 알린다', (_, change, line) => {
    expect(lines(change)).toMatch(line);
  });
  it('요청한 요구사항의 규칙 변경을 그 요청의 결과로 붙인다', () => {
    const after = demo((l) => (bookings(l).unique[0]!.columns = ['show', 'seat']));
    const diff = compareDemos(demo(), after);
    const ask = (point: string) =>
      requestOutcomes(
        diff,
        [{ id: point, kind: 'check', target: point, text: '수정', point }],
        after
      )[0]!;
    expect(ask('R3').outcome).toBe('차이 확인');
    expect(ask('R3').changes[0]!.after!.area).toContain('등록');
    expect(ask('R4').outcome).toBe('차이 없음');
  });
  it('한 규칙에 요구사항이 여럿이면 어느 것으로 요청해도 그 변경을 찾는다', () => {
    const both = (l: Layout) => (bookings(l).search!.points = ['R1', 'R6']);
    const after = demo((l) => {
      both(l);
      bookings(l).search!.multiple = false;
    });
    const [result] = requestOutcomes(
      compareDemos(demo(both), after),
      [{ id: 'a', kind: 'check', target: 'R6', text: '수정', point: 'R6' }],
      after
    );
    expect(result!.outcome).toBe('차이 확인');
  });
  it('내부 이름만 바뀐 규칙은 같고, 모양만 바뀐 시연은 스타일 변경이다', () => {
    const renamed = demo((l) => {
      const t = bookings(l);
      t.columns[3]!.id = 'place';
      t.search!.columns = ['no', 'name', 'place'];
      t.unique[0]!.columns = ['show', 'round', 'place'];
    });
    expect(diffLines(compareDemos(demo(), renamed))).toEqual(['화면과 동작 차이 없음']);
    const styled = compareDemos(
      demo(),
      demo((l) => (l.css += 'h1{color:#123456}'))
    );
    expect(styled).toMatchObject({ changes: [], style: true });
    expect(hasDifference(compareDemos(demo(), demo()))).toBe(false);
  });
});

it('전달본의 진행 자료에 규칙, 가정과 미지원을 적고 문구 수정은 목록에도 적용한다', () => {
  const m = meeting();
  m.versions = [demo((l) => (bookings(l).unique[0]!.assumed = true))];
  const guide = preparePresentation(m, 1).files['시연진행자료.md']!;
  expect(guide).toMatch(/R5.*미지원.*기존 표를 무효/);
  expect(guide).toMatch(/가정.*공연·회차·좌석/);
  const edited = editLabels(m.versions[0]!, '예매자', '예매한 분');
  expect(layoutHtml(edited.layout!, 'none')).toContain('예매한 분');
  expect(edited.layout!.work!.tables[0]!.rows).toEqual(bookingLayout().work!.tables[0]!.rows);
});
