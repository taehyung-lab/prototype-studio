import { describe, expect, it } from 'vitest';
import {
  compareDemos,
  describeChange,
  diffLines,
  hasDifference,
  otherChanges,
  requestOutcomes,
  toReview,
} from './demo-diff';
import { makeMeeting, version, type Meeting, type Version } from './meeting';
import { preparePresentation } from './presentation';
import { emptyDraft, requestedItems } from './revision';

// 가상 예매 시연. 수정 전후를 AI 설명이 아니라 실제 화면으로 비교하는지 본다.
const base = {
  html:
    '<section data-screen="list"><h1>예매 목록</h1><label>예매번호 <input id="no" type="text"></label>' +
    '<button id="find" data-point="R1" data-set="found=yes">조회</button>' +
    '<button id="new" data-point="R2" data-go="form">등록</button>' +
    '<p data-point="R1" data-show="found=yes">A1 1건</p></section>' +
    '<section data-screen="form"><h1>예매 등록</h1><output data-bind="no"></output><button id="back" data-go="list">목록</button></section>',
  css: '#find{color:#222222}',
};
const meeting = (): Meeting => ({
  ...makeMeeting('가상 예매', '2026-01-01', [{ name: '회의', body: '예매 조회\n예매 등록' }]),
  points: [
    { id: 'R1', text: '예매 조회' },
    { id: 'R2', text: '예매 등록' },
  ],
});
const demo = (html = base.html, css = base.css, summary = '설명'): Version => ({
  ...version(meeting(), '', 'check', false),
  layout: { html, css, summary },
  summary,
});
const edit = (from: string, to: string) => {
  expect(base.html).toContain(from);
  return demo(base.html.replaceAll(from, to));
};

describe('두 시연의 실제 차이', () => {
  it('설명만 다르면 같은 시연이다', () => {
    expect(compareDemos(demo(), demo(base.html, base.css, '좌석 검색을 추가했습니다')).state).toBe(
      'same'
    );
  });
  it('연결이 그대로인 내부 id 변경은 무시하고, 연결이나 스타일이 끊기면 무시하지 않는다', () => {
    const renamed = base.html
      .replace('id="no"', 'id="booking"')
      .replace('data-bind="no"', 'data-bind="booking"')
      .replace('id="find"', 'id="search"');
    expect(compareDemos(demo(), demo(renamed, '#search{color:#222222}')).state).toBe('same');
    expect(compareDemos(demo(), demo(renamed))).toMatchObject({ state: 'changed', style: true });
    const rebound = base.html.replace('data-bind="no"', 'data-bind="find"');
    expect(compareDemos(demo(), demo(rebound)).changes).toHaveLength(1);
  });
  it('문구, 입력 조건, 이동, 상태 변경을 나누어 알린다', () => {
    const kinds = (v: Version) => compareDemos(demo(), v).changes.flatMap((c) => c.kinds);
    expect(kinds(edit('>조회<', '>검색<'))).toEqual(['표시 문구']);
    expect(kinds(edit('type="text"', 'type="number" required'))).toEqual(['입력 조건']);
    expect(kinds(edit('data-go="list"', 'data-go="form"'))).toEqual(['이동']);
    expect(kinds(edit('data-set="found=yes"', 'data-set="found=no"'))).toEqual(['상태 변경']);
  });
  it('CSS만 다르면 스타일 변경으로 따로 둔다', () => {
    expect(compareDemos(demo(), demo(base.html, '#find{color:#ff0000}'))).toMatchObject({
      state: 'changed',
      style: true,
      changes: [],
    });
  });
  it('화면 순서나 항목 순서가 바뀐 것도 차이다', () => {
    const swapped = base.html.replace(
      /(<button id="find".*?<\/button>)(<button id="new".*?<\/button>)/,
      '$2$1'
    );
    expect(compareDemos(demo(), demo(swapped)).changes.flatMap((c) => c.kinds)).toEqual(['순서']);
  });
  it('생성 방식이 달라 대응을 확정할 수 없으면 비교 불가다', () => {
    const { layout: _layout, ...plain } = demo();
    const form: Version = {
      ...plain,
      design: {
        summary: '폼',
        accent: '#111111',
        screens: [
          {
            title: '예매 목록',
            items: [
              { id: 'go', type: 'button', label: '조회', value: '1', required: false, point: 'R1' },
            ],
          },
        ],
      },
    };
    expect(compareDemos(demo(), form).state).toBe('unknown');
  });
  it('이전·이후 위치를 각 시연에 실제로 있는 이름으로 준다', () => {
    const [change] = compareDemos(demo(), edit('>조회<', '>검색<')).changes;
    expect(change).toMatchObject({
      point: 'R1',
      before: { text: '조회', area: 'find · 조회' },
      after: { text: '검색', area: 'find · 검색' },
    });
    expect(describeChange(change!)).toContain('조회 → 검색');
  });
});

describe('요청별 결과', () => {
  const requested = (): ReturnType<typeof requestedItems> => {
    const m = { ...meeting(), versions: [demo()] };
    m.versions[0]!.checks = {
      R1: { state: '다르게 됨', note: '조회를 검색으로' },
      R2: { state: '다르게 됨', note: '등록을 예매로' },
    };
    return requestedItems(m, { ...emptyDraft, checkIds: ['R1', 'R2'] });
  };
  it('요청 두 건 중 한 건만 바뀌면 나머지는 차이 없음이다', () => {
    const after = edit('>조회<', '>검색<');
    const results = requestOutcomes(compareDemos(demo(), after), requested(), after);
    expect(results.map((r) => r.outcome)).toEqual(['차이 확인', '차이 없음']);
    expect(results.map((r) => r.behavior)).toEqual(['미확인', '미확인']);
  });
  it('개발자가 새 버전에서 확인한 결과만 동작 통과·실패로 센다', () => {
    const after = { ...edit('>조회<', '>검색<'), checks: { R1: { state: '반영됨' as const } } };
    const results = requestOutcomes(compareDemos(demo(), after), requested(), after);
    expect(results.map((r) => r.behavior)).toEqual(['통과', '미확인']);
  });
  it('같은 화면에 연결을 모르는 변경만 있으면 반영됐다고도 안 됐다고도 하지 않는다', () => {
    const after = edit('</h1><label>', '</h1><p>안내</p><label>');
    const results = requestOutcomes(compareDemos(demo(), after), requested(), after);
    expect(results.map((r) => r.outcome)).toEqual(['비교 불가', '비교 불가']);
  });
  const free = [
    { id: 'text', kind: 'text' as const, text: '좌석 검색 조건 추가', target: '수정 요청' },
  ];
  it('위치 없는 요청에는 다른 곳의 변경이나 스타일 변경을 결과로 붙이지 않는다', () => {
    for (const after of [
      edit('>등록</button>', '>신규 등록</button>'),
      demo(base.html, '#find{color:#ff0000}'),
    ]) {
      const diff = compareDemos(demo(), after);
      const results = requestOutcomes(diff, free, after);
      expect(results).toMatchObject([{ outcome: '비교 불가', behavior: '미확인', changes: [] }]);
      expect(otherChanges(diff, results)).toEqual(diff.changes);
      expect(toReview(results).map((r) => r.id)).toEqual(['text']);
    }
    const same = requestOutcomes(compareDemos(demo(), demo()), free, demo());
    expect(same[0]!.outcome).toBe('차이 없음');
  });
  it('요구사항 연결만 고친 것은 화면 변경이 아니라 연결 변경으로 따로 알린다', () => {
    const wrong = base.html.replace(
      '<button id="new" data-point="R2"',
      '<button id="new" data-point="R1"'
    );
    const after = demo();
    const diff = compareDemos(demo(wrong), after);
    expect(diff).toMatchObject({
      state: 'same',
      changes: [],
      links: [{ text: '등록', from: 'R1', to: 'R2' }],
    });
    expect(diffLines(diff)).toEqual([
      '화면과 동작 차이 없음',
      '요구사항 연결 변경 · 예매 목록 · 등록 · R1 → R2',
    ]);
    const [first, second] = requestOutcomes(diff, requested(), after);
    expect([first!.outcome, second!.outcome]).toEqual(['연결만 변경', '연결만 변경']);
    expect(requestOutcomes(diff, free, after)[0]!.outcome).toBe('비교 불가');
    expect(hasDifference(diff)).toBe(true);
    expect(hasDifference(compareDemos(demo(), demo()))).toBe(false);
  });
  it('문구와 연결이 함께 바뀌면 이전 요구사항 요청에서도 그 변경을 찾는다', () => {
    const after = edit(
      'data-point="R2" data-go="form">등록<',
      'data-point="R1" data-go="form">예매<'
    );
    const results = requestOutcomes(compareDemos(demo(), after), requested(), after);
    expect(results[1]!.outcome).toBe('차이 확인');
  });
  it('요청 시점의 의견과 답글을 고정해 나중 답글이 섞이지 않는다', () => {
    const m = { ...meeting(), versions: [demo()] };
    m.comments = [
      { id: 'c1', version: 1, target: 'find · 조회', text: '검색으로', replies: ['네'] },
    ];
    const items = requestedItems(m, { ...emptyDraft, feedbackIds: ['c1'] });
    m.comments[0]!.replies.push('나중 답글');
    expect(items[0]!.replies).toEqual(['네']);
  });
});

describe('전달본 비교', () => {
  const deliver = (versions: Version[], n: number, delivered: number) => {
    const m = { ...meeting(), versions };
    m.presentations = [{ version: delivered, createdAt: '', files: {} }];
    return preparePresentation(m, n).files['변경내역.md']!;
  };
  it('AI 설명이 아니라 두 전달본의 실제 차이를 적는다', () => {
    const same = deliver([demo(), demo(base.html, base.css, '좌석 검색을 추가했습니다')], 2, 1);
    expect(same).toContain('화면과 동작 차이 없음');
    expect(same).not.toContain('좌석 검색');
    expect(deliver([demo(), edit('>조회<', '>검색<')], 2, 1)).toContain('조회 → 검색');
  });
  it('연결만 고친 전달본도 화면 변경과 구분해 적는다', () => {
    const wrong = demo(base.html.replace('id="new" data-point="R2"', 'id="new" data-point="R1"'));
    const text = deliver([wrong, demo()], 2, 1);
    expect(text).toContain('화면과 동작 차이 없음');
    expect(text).toContain('요구사항 연결 변경 · 예매 목록 · 등록 · R1 → R2');
  });
  it('전달 전에 되돌린 중간 변경은 적지 않는다', () => {
    const text = deliver([demo(), edit('>조회<', '>검색<'), demo()], 3, 1);
    expect(text).toContain('화면과 동작 차이 없음');
    expect(text).not.toContain('검색');
  });
});
