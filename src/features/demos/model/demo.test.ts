import { describe, expect, it } from 'vitest';
import {
  changedScreens,
  countLinks,
  keepAgreed,
  adoptProposal,
  mergeNotes,
  missingRefs,
  placeScreens,
  settleNotes,
  soundNotes,
  type Demo,
  type Note,
  type NoteText,
  type Screen,
} from './demo';
import type { Unit } from './materials';

const unit = (id: string, screens: string[], refs: string[] = []): Unit => ({
  id,
  product: '예약',
  text: '',
  refs,
  originals: {},
  pictures: [],
  screens: screens.map((s) => ({ id: s, label: s, pictures: [] })),
});
const screen = (id: string, from: string[], u = 'a1'): Screen => ({
  id,
  unit: u,
  menu: '예약',
  title: id,
  from,
});
const text = (over: Partial<NoteText> = {}): NoteText => ({
  refs: ['a1i1q1'],
  screens: ['list'],
  status: '합의',
  text: '이름으로 찾는다',
  topic: '예약 찾기',
  teams: [],
  talk: '',
  adds: [],
  shown: '시연에 있음',
  reason: '',
  ...over,
});
describe('빠짐없이 확인', () => {
  it('AI가 빠뜨린 시안은 참고 화면에 모으고, 두 번 넣거나 지어낸 시안은 받지 않고, 시안 없는 묶음에 화면을 지어내지 않는다', () => {
    const units = [unit('a1', ['a1i1', 'a1i2', 'a1i3']), unit('b1', [])];
    const placed = placeScreens(
      [screen('list', ['a1i1', '없는것']), screen('again', ['a1i1']), screen('list', ['a1i2'])],
      units
    );
    expect(placed.map((s) => [s.id, s.from])).toEqual([
      ['list', ['a1i1']],
      ['rest_a1', ['a1i2', 'a1i3']],
    ]);
  });
  it('정리글이 다루지 않은 번호를 찾고, 원본에 없는 번호만 인용한 글은 뺀다', () => {
    const notes = soundNotes(
      [text({ refs: ['a1i1q1', 'x'], screens: ['list', '없는화면'] }), text({ refs: ['지어냄'] })],
      new Set(['a1i1q1', 'a1i1q2']),
      [screen('list', [])]
    );
    expect(notes).toEqual([text()]);
    expect(missingRefs(['a1i1q1', 'a1i1q2'], notes)).toEqual(['a1i1q2']);
    const demo = {
      screens: [screen('list', ['a1i1'])],
      notes,
      problems: [],
      unsure: [],
    } as unknown as Demo;
    expect(countLinks(demo, [unit('a1', ['a1i1', 'a1i2'], ['a1i1q1', 'a1i1q2'])])).toEqual({
      refs: 2,
      linked: 1,
      screens: 2,
      placed: 1,
      problems: 0,
      unsure: 0,
    });
  });
});
describe('정리글이 시연에 들어갔는지', () => {
  const settle = (
    over: Partial<NoteText>,
    reports: Parameters<typeof settleNotes>[2],
    open: string[] = []
  ) => {
    const [n] = settleNotes(
      [{ ...text({ screens: ['list', 'form'], ...over }), id: 'n1' }],
      [screen('list', []), screen('form', [], 'b1')],
      reports,
      new Set(open)
    );
    return [n!.shown, n!.reason];
  };
  const at = (
    item: string,
    state: '설계서에 있음' | '정해야 함' | '다른 화면의 일' = '설계서에 있음'
  ) => [{ note: 'n1', items: item ? [item] : [], state, question: '' }];
  const both = { a1: at('a1i1.1'), b1: at('b1i1.1') };
  it('맡은 묶음이 모두 항목으로 답했을 때만 있다고 하고, 답이 없는 화면은 이름을 알린다', () => {
    expect(settle({}, both)).toEqual(['시연에 있음', '']);
    expect(settle({}, { a1: at('a1i1.1'), b1: [] })).toEqual([
      '일부만',
      '들어가지 않은 화면: form',
    ]);
    expect(settle({}, { a1: at('a1i1.1'), b1: at('', '다른 화면의 일') })[0]).toBe('시연에 있음');
    expect(settle({}, { a1: at(''), b1: at('') })[0]).toBe('없음');
  });
  it('AI가 들어갔다고 해도 그 항목의 일이 정해지지 않았으면 일부만이다', () => {
    expect(settle({}, both, ['b1i1.1'])[0]).toBe('일부만');
  });
  it('정해지지 않은 글은 빠졌다고 알리지 않고, 이번에 설계하지 않은 화면은 앞의 상태를 지킨다', () => {
    expect(settle({ status: '미확정' }, both)).toEqual(['없음', '']);
    expect(settle({ shown: '없음' }, { a1: at('a1i1.1') })[0]).toBe('일부만');
    expect(settle({ shown: '일부만', reason: '앞의 이유' }, {})).toEqual(['일부만', '앞의 이유']);
  });
});
describe('이전 합의 보호', () => {
  const before: Note[] = [
    { ...text(), id: 'n1' },
    { ...text({ status: '미확정', refs: ['a1i2q1'] }), id: 'n2' },
  ];
  const changed = [
    { ...text({ text: '번호로 찾는다', refs: ['b1p1'] }), replaces: 'n1' },
    { ...text({ text: '확정했다', refs: ['b1p2'] }), replaces: 'n2' },
    { ...text({ text: '새 내용', refs: ['b1p3'] }), replaces: '' },
  ];
  it('새 자료는 합의한 글을 덮지 못하고 다른 내용으로만 붙는다. 미확정은 정해진다', () => {
    const notes = mergeNotes(before, changed, 2, false);
    expect(notes[0]).toMatchObject({
      text: '이름으로 찾는다',
      proposals: [{ id: 'n1-2-1', text: '번호로 찾는다', round: 2 }],
    });
    expect(notes[1]).toMatchObject({ text: '확정했다', refs: ['a1i2q1', 'b1p2'] });
    expect(notes[2]).toMatchObject({ id: 'n3', text: '새 내용' });
    expect(before[0]).not.toHaveProperty('proposals');
  });
  it('제안으로 남긴 번호는 빠진 것이 아니고, 기존 합의를 유지해도 근거와 이유가 남는다', () => {
    const notes = mergeNotes(before, changed, 2, false);
    expect(missingRefs(['a1i1q1', 'b1p1'], notes)).toEqual([]);
    expect(keepAgreed(notes, 'n1-2-1')[0]).toMatchObject({
      text: '이름으로 찾는다',
      refs: ['a1i1q1', 'b1p1'],
      reason: '2차 자료의 다른 내용은 채택하지 않음: 번호로 찾는다',
      proposals: [],
    });
  });
  it('글을 바꿔도 없앤다고 하지 않은 항목은 남고, 번호가 밀리지 않는다', () => {
    const add = (kind: '입력칸' | '버튼', text: string, replaces = '') => ({
      kind,
      text,
      replaces,
      places: ['lend'],
      rows: [],
      uses: [],
      quote: '',
    });
    const old = [
      { ...text({ adds: [add('입력칸', '물품'), add('버튼', '빌리기')] }), id: 'n1' },
    ] as Note[];
    const names = (notes: Note[]) => notes[0]!.adds.map((a) => a.text);
    const given = (adds: ReturnType<typeof add>[]) => [
      { ...text({ text: '두 번 빌릴 수 있다', adds }), replaces: 'n1' },
    ];
    // 받아들인 제안이 항목을 되풀이해 적지 않았다고 화면이 비면 안 된다.
    const adopted = adoptProposal(mergeNotes(old, given([]), 2, false), 'n1-2-1');
    expect(adopted[0]!.text).toBe('두 번 빌릴 수 있다');
    expect(names(adopted)).toEqual(['물품', '빌리기']);
    expect(names(mergeNotes(old, given([]), 1, true))).toEqual(['물품', '빌리기']);
    // 바꾸거나 없앤다고 적은 것만 그 자리에서 바뀌고, 새 것은 뒤에 붙는다.
    const edits = [add('입력칸', '', '물품'), add('버튼', '대여', '빌리기'), add('입력칸', '비고')];
    expect(names(mergeNotes(old, given(edits), 1, true))).toEqual(['', '대여', '비고']);
  });
  it('개발자가 요청하면 바꾸고 이전 근거도 남긴다', () => {
    const notes = mergeNotes(before, changed, 1, true);
    expect(notes[0]).toMatchObject({ text: '번호로 찾는다', refs: ['a1i1q1', 'b1p1'] });
  });
});
it('그리는 데 쓰는 것이 달라진 화면만 바뀌었다고 알린다', () => {
  const button = { kind: '버튼' as const, value: '', sample: false };
  const demo: Demo = {
    screens: [screen('list', ['a1i1']), screen('detail', ['a1i2'])],
    base: { tables: [], rules: [], css: '' },
    notes: [],
    items: {
      a1i1: [{ ...button, id: 'a1i1.1', text: '검색' }],
      a1i2: [{ ...button, id: 'a1i2.1', text: '저장' }],
    },
    specs: {
      a1: {
        actions: ['a1i1.1', 'a1i2.1'].map((id) => ({
          items: [id],
          do: '정해야 함',
          to: '',
          sets: [],
          basis: '없음',
          ref: '',
          quote: '',
          question: '',
        })),
        conditions: [],
        unique: [],
        waiting: [],
        choices: [],
        enter: false,
        questions: [],
      },
    },
    scripts: {},
    problems: [],
    unsure: [],
  };
  const changed = (edit: (d: Demo) => void) => {
    const after = structuredClone(demo);
    edit(after);
    return changedScreens(demo, after).map((s) => s.id);
  };
  expect(changed(() => {})).toEqual([]);
  expect(changed((d) => (d.items.a1i1![0]!.text = '찾기'))).toEqual(['list']);
  expect(changed((d) => (d.specs!.a1!.actions[1]!.do = '저장'))).toEqual(['detail']);
  expect(changed((d) => (d.specs!.a1!.actions[1]!.quote = '근거만 바뀜'))).toEqual([]);
  expect(changed((d) => d.specs!.a1!.actions.reverse())).toEqual([]);
  expect(changed((d) => d.screens.push(screen('new', [])))).toEqual(['new']);
});
