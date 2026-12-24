import { describe, expect, it } from 'vitest';
import { demoHtml } from './demo-html';
import type { Demo, Table } from './demo';
import { toUnits } from './materials';
import { compareView, soundTables, type Item, type Seen } from './source';

/** 시안에 적힌 값은 이름처럼 그대로 보여야 한다. 도서 대출로 검사한다. */
const item = (over: Partial<Item>): Item => ({
  id: 'a1i1.1',
  kind: '글',
  text: '',
  value: '',
  sample: false,
  rows: [],
  ...over,
});
const items = [
  item({ id: 'a1i1.1', kind: '제목', text: '겨울 독서 모임', sample: true }),
  item({
    id: 'a1i1.2',
    kind: '표의 열',
    text: '회원',
    value: '한서점',
    rows: ['한서점', '윤책방'],
  }),
  item({ id: 'a1i1.3', text: '반납일', value: '2026-01-02' }),
  item({ id: 'a1i1.4', text: '검색결과 : 1,100', sample: true }),
];
const seen = (...texts: string[]): Seen => ({
  controls: [{ from: 'a1i1.2', name: '회원', group: '열' }],
  texts,
  hints: [],
  values: [],
});
const compare = (...texts: string[]) =>
  compareView(seen(...texts), items, '봄날 낭독회').join('\n');

describe('시안의 값', () => {
  const all = ['겨울 독서 모임', '한서점', '윤책방', '반납일', '2026-01-02', '검색결과 : 2'];
  it('시안에 적힌 값이 모두 보이면 알리지 않고, 건수는 실제 수여도 된다', () =>
    expect(compare(...all)).toBe(''));
  const without = (gone: string, instead: string) => all.map((x) => (x === gone ? instead : x));
  it.each([
    ['제목의 값을 다른 이름으로 바꿈', '겨울 독서 모임', '봄날 낭독회'],
    ['둘째 행이 빠짐', '윤책방', ''],
    ['날짜를 바꿈', '2026-01-02', '2026-05-09'],
  ])('잡아낸다: %s', (_, gone, instead) =>
    expect(compare(...without(gone, instead))).toContain('시안의 값이 보이지 않음: ' + gone)
  );
  it('이름 없는 열과 글로 적힌 건수는 빠졌다고 하지 않되, 이름 없는 열의 값은 본다', () => {
    const list = [
      item({ kind: '표의 열', text: '', rows: ['연체'] }),
      item({ id: 'a1i1.2', text: '검색결과', value: '1,100' }),
    ];
    const at = (...texts: string[]) =>
      compareView({ controls: [], texts, hints: [], values: [] }, list, '');
    expect(at('검색결과', '연체')).toEqual([]);
    expect(at('검색결과')).toEqual(['시안의 값이 보이지 않음: 연체']);
  });
  it('입력칸에 들어 있는 값도 보이는 것으로 친다', () => {
    const field = [item({ kind: '입력칸', text: '메모', value: '창가 자리' })];
    const at = (values: string[]) =>
      compareView(
        {
          controls: [{ from: 'a1i1.1', name: '메모', group: '입력' }],
          texts: [],
          hints: [],
          values,
        },
        field,
        ''
      );
    expect(at(['창가 자리'])).toEqual([]);
    expect(at([''])).toHaveLength(1);
  });
});

describe('공통 자료의 값', () => {
  const tables: Table[] = [
    {
      name: 'members',
      note: '',
      columns: ['id', 'name', 'joined', 'active'].map((name) => ({ name, values: '' })),
      rows: [
        ['m1', '한서점', '2026.01.02', 'true'],
        ['m2', '지어낸이', '2026-09-09', 'false'],
      ],
    },
    {
      name: 'loans',
      note: '',
      columns: ['id', 'memberId'].map((name) => ({ name, values: '' })),
      rows: [['l1', 'm2']],
    },
  ];
  it('시안과 글에 없는 값은 비우고 무엇을 비웠는지 알린다. 표끼리 잇는 id와 참거짓은 둔다', () => {
    const { tables: kept, blanked } = soundTables(tables, '', { a1i1: items });
    expect(kept[0]!.rows).toEqual([
      ['m1', '한서점', '2026.01.02', 'true'],
      ['m2', '', '', 'false'],
    ]);
    expect(kept[1]!.rows).toEqual([['l1', 'm2']]);
    expect(blanked).toEqual(['지어낸이', '2026-09-09']);
  });
  it('글에만 있는 값도 자료에 있는 값이다', () =>
    expect(soundTables(tables, '지어낸이 님이 2026-09-09에 가입', {}).blanked).toEqual([
      '한서점',
      '2026.01.02',
    ]));
});

it('화면 글자만 있는 문서는 번호를 지키되 정리와 시연에 쓰지 않는다', () => {
  const units = toUnits([
    { type: 'text', name: '도구.html', body: '저장\n닫기', unused: true },
    { type: 'text', name: '회의', body: '반납일을 늘린다' },
  ]);
  expect(units.map((u) => u.id)).toEqual(['b1']);
});

it('같은 팀은 한 팀으로 묶고, 함께 적힌 팀은 나눈다', () => {
  const note = (id: string, teams: string[]) =>
    ({ id, teams, refs: [], screens: [], adds: [], proposals: [] }) as unknown as Demo['notes'][0];
  const html = demoHtml({
    title: '시연',
    label: '1차',
    products: {},
    demo: {
      screens: [],
      base: { tables: [], rules: [], css: '' },
      items: {},
      scripts: {},
      problems: [],
      unsure: [],
      notes: [note('n1', ['운영', '운영팀']), note('n2', ['운영&사업팀']), note('n3', ['기획'])],
    },
  });
  expect([...html.matchAll(/"teams":(\[[^\]]*\])/g)].map((m) => JSON.parse(m[1]!))).toEqual([
    ['운영팀'],
    ['운영팀', '사업팀'],
    ['기획'],
  ]);
});
