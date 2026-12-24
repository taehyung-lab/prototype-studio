import { describe, expect, it } from 'vitest';
import type { Note, Screen } from './demo';
import { compareView, soundAdds, viewItems, type Item, type Seen } from './source';

/** 도서 대출 목록 시안 하나. 어떤 업무든 같은 기준이 적용되는지 보려고 실제 자료와 다른 업무를 쓴다. */
const screens: Screen[] = [
  { id: 'loans', unit: 'a1', menu: '대출', title: '대출 목록', from: ['a1i1'] },
  { id: 'members', unit: 'a2', menu: '회원', title: '회원 목록', from: ['a2i1'] },
];
const items: Record<string, Item[]> = {
  a1i1: [
    { id: 'a1i1.1', kind: '제목', text: '대출 목록', value: '', sample: false },
    {
      id: 'a1i1.2',
      kind: '입력칸',
      text: '회원 이름 *',
      value: '이름을 입력하세요',
      sample: false,
    },
    { id: 'a1i1.3', kind: '표의 열', text: '반납일', value: '2026-01-02', sample: false },
    { id: 'a1i1.4', kind: '체크박스', text: '', value: '', sample: false },
    { id: 'a1i1.5', kind: '버튼', text: '반납', value: '', sample: false },
    { id: 'a1i1.6', kind: '버튼', text: '[돋보기]', value: '', sample: false },
  ],
};
const good: Seen = {
  controls: [
    { from: 'a1i1.2', name: '회원 이름', group: '입력' },
    { from: 'a1i1.3', name: '반납일', group: '열' },
    { from: 'a1i1.4', name: '', group: '고르기' },
    { from: 'a1i1.5', name: '반납', group: '누르기' },
    { from: 'a1i1.6', name: '검색', group: '누르기' },
  ],
  texts: ['대출 목록', '2026-01-02', '가상회원'],
  hints: ['이름을 입력하세요'],
};
const note = (over: Partial<Note> = {}): Note => ({
  id: 'n1',
  refs: ['a1i1q1'],
  screens: ['loans'],
  status: '합의',
  text: '연장 버튼을 둔다',
  topic: '예약 찾기',
  teams: [],
  talk: '',
  adds: [],
  shown: '시연에 있음',
  reason: '',
  ...over,
});
const add = (over: object = {}) => ({
  kind: '버튼' as const,
  text: '연장',
  places: ['loans'],
  replaces: '',
  uses: [] as string[],
  quote: '연장 버튼을 추가',
  ...over,
});
const known = '대출 목록 회원 이름 이름을 입력하세요 반납일 반납 가상회원';
const compare = (seen: Seen, notes: Note[] = []) =>
  compareView(seen, viewItems({ screens, items, notes }, 'a1i1'), known);
const without = (from: string): Seen => ({
  ...good,
  controls: good.controls.filter((c) => c.from !== from),
});

describe('화면과 시안의 대조', () => {
  it('시안에 있는 것만 모두 있으면 알리지 않는다', () => {
    expect(compare(good)).toEqual([]);
  });
  const extra = (c: Seen['controls'][number]): Seen => ({
    ...good,
    controls: [...good.controls, c],
  });
  const cases: [string, Seen, string][] = [
    ['근거 없이 더한 칸', extra({ from: '', name: '표지 그림', group: '입력' }), '표지 그림'],
    [
      '다른 항목의 번호를 빌린 버튼',
      extra({ from: 'a1i1.5', name: '일괄 연장', group: '누르기' }),
      '일괄 연장',
    ],
    ['없는 번호를 댄 버튼', extra({ from: 'a9i9.1', name: '연장', group: '누르기' }), '연장'],
    ['빠진 입력칸', without('a1i1.2'), '회원 이름'],
    ['빠진 표의 열', without('a1i1.3'), '반납일'],
    ['이름 없는 체크박스가 빠짐', without('a1i1.4'), '체크박스'],
    [
      '체크박스를 버튼으로 바꿈',
      {
        ...good,
        controls: good.controls.map((c) =>
          c.from === 'a1i1.4' ? { ...c, name: '선택', group: '누르기' as const } : c
        ),
      },
      '체크박스',
    ],
    ['빠진 제목', { ...good, texts: ['2026-01-02', '가상회원'] }, '대출 목록'],
    ['지어낸 안내 글', { ...good, texts: [...good.texts, '연체료가 부과됩니다'] }, '연체료가'],
  ];
  for (const [name, seen, found] of cases)
    it('잡아낸다: ' + name, () => expect(compare(seen).join('\n')).toContain(found));
  it('건수처럼 숫자와 기호만 있는 글은 지어낸 글로 보지 않는다', () => {
    expect(compare({ ...good, texts: [...good.texts, '3건', '12,000원 / 1', '→'] })).toEqual([]);
  });
});
describe('글로 더하는 항목', () => {
  const agreed = note({ adds: [add()] });
  it('합의한 버튼은 근거 번호로 받고, 없으면 빠졌다고 알린다', () => {
    const seen: Seen = {
      ...good,
      controls: [...good.controls, { from: 'n1.1', name: '연장', group: '누르기' }],
    };
    expect(compare(seen, [agreed])).toEqual([]);
    expect(compare(good, [agreed]).join()).toContain('연장');
  });
  it('시안의 항목을 대신하면 원래 항목은 없어야 한다', () => {
    const changed = note({ adds: [add({ replaces: '반납' })] });
    const list = viewItems({ screens, items, notes: [changed] }, 'a1i1').map((x) => x.id);
    expect(list).not.toContain('a1i1.5');
    expect(list).toContain('n1.1');
  });
  const source = '회의에서 연장 버튼을\n추가하기로 했다';
  const pictured = { screens: [screens[0]!, { ...screens[1]!, from: [] }], items };
  it('자료에 그대로 있는 글을 근거로 댄 것만 남기고, 뺀 것은 이유로 남긴다', () => {
    expect(soundAdds(agreed, source, pictured)).toMatchObject({ adds: [add()] });
    const made = soundAdds(note({ adds: [add({ quote: '알림 버튼을 추가' })] }), source, pictured);
    expect(made.adds).toEqual([]);
    expect(made.lost).toEqual(['연장']);
  });
  it('글이 바꾸려는 조작이 실제로 있는 화면에만 적용한다', () => {
    const uses = (...names: string[]) =>
      soundAdds(note({ adds: [add({ uses: names })] }), source, pictured).adds.length;
    expect(uses('체크박스', '반납')).toBe(1);
    // 고른 뒤 '확인'을 누르는 화면의 이야기다. 이 목록에는 확인이 없다.
    expect(uses('체크박스', '확인')).toBe(0);
  });
  it('같은 화면의 다른 시안에 있는 조작으로 목록을 바꾸지 않는다', () => {
    const popup = [
      { id: 'a1i9.1', kind: '체크박스' as const, text: '', value: '', sample: false },
      { id: 'a1i9.2', kind: '버튼' as const, text: '확인', value: '', sample: false },
    ];
    const both = {
      screens: [{ ...screens[0]!, from: ['a1i1', 'a1i9'] }],
      items: { ...items, a1i9: popup },
    };
    const put = (...places: string[]) =>
      soundAdds(note({ adds: [add({ places, uses: ['체크박스', '확인'] })] }), source, both);
    expect(put('loans').adds).toMatchObject([{ places: ['a1i9'] }]);
    expect(put('a1i1').adds).toEqual([]);
    const demo = { ...both, notes: [put('loans')] };
    expect(viewItems(demo, 'a1i1').map((x) => x.id)).not.toContain('n1.1');
    expect(viewItems(demo, 'a1i9').map((x) => x.id)).toContain('n1.1');
  });
  it('건수와 쪽 번호는 자료에 따라 달라도 되지만, 칸과 열은 그렇게 읽었어도 있어야 한다', () => {
    const missing = (kind: '버튼' | '입력칸', sample: boolean) =>
      compareView(
        { controls: [], texts: [], hints: [] },
        [{ id: 'x', kind, text: '67', value: '', sample }],
        ''
      );
    expect(missing('버튼', true)).toEqual([]);
    expect(missing('버튼', false)).toHaveLength(1);
    expect(missing('입력칸', true)).toHaveLength(1);
  });
  it('시안이 있는 화면은 합의만 바꿀 수 있고, 시안이 없는 화면은 글이 말한 항목으로 만든다', () => {
    const both = add({ places: ['loans', 'members'] });
    const asked = soundAdds(note({ status: '요청', adds: [both] }), source, pictured);
    expect(asked.adds).toMatchObject([{ places: ['members'] }]);
    const list = viewItems(
      { screens: [{ ...screens[1]!, from: [] }], items: {}, notes: [{ ...note(), ...asked }] },
      'members'
    );
    expect(list.map((x) => x.text)).toEqual(['연장']);
  });
  it('나중 글이 없앤다고 한 것은 앞의 글이 더한 항목이어도 보이지 않는다', () => {
    const lend = [{ ...screens[1]!, from: [] }];
    const one = { ...note({ adds: [add({ places: ['members'] })] }), id: 'n1' };
    const off = {
      ...note({ adds: [add({ text: '', replaces: '연장', places: ['members'] })] }),
      id: 'n2',
    };
    const seen = (notes: (typeof one)[]) =>
      viewItems({ screens: lend, items: {}, notes }, 'members').map((x) => x.text);
    expect(seen([one])).toEqual(['연장']);
    expect(seen([one, off])).toEqual([]);
  });
});
