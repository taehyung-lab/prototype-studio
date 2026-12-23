import { describe, expect, it } from 'vitest';
import {
  applyEdits,
  contested,
  changedScreens,
  countLinks,
  keepAgreed,
  mergeNotes,
  mergeRules,
  missingRefs,
  placeScreens,
  settleShown,
  soundNotes,
  unknownNames,
  type Demo,
  type Note,
  type NoteText,
  type Rule,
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
const rule = (over: Partial<Rule> = {}): Rule => ({
  name: 'price',
  meaning: '',
  refs: ['a1i1q1'],
  quote: '',
  code: '(db)=>1',
  examples: [],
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
describe('코드의 이름 대조', () => {
  const demo = {
    screens: [screen('list', [])],
    base: {
      css: '',
      rules: [rule()],
      tables: [{ name: 'bookings', note: '', columns: [{ name: 'id', values: '' }], rows: [] }],
    },
  };
  it('입력한 뒤에만 부르는 이름도 별칭까지 따라가 찾는다', () => {
    const code =
      "const D=Demo,R=D.rules,db=Demo.db;b.onclick=()=>{R.price(1);R.discount(2);db.bookings.push({});db.shows;Demo.go('detail')}";
    expect(unknownNames(code, demo).sort()).toEqual([
      '공통 규칙에 없는 이름 discount',
      '공통 자료에 없는 표 shows',
      '없는 화면으로 이동 detail',
    ]);
  });
  it('맞는 이름과 상관없는 객체는 알리지 않는다', () => {
    expect(
      unknownNames("Demo.rules.price();Demo.db.bookings;form.rules.any;Demo.go('list')", demo)
    ).toEqual([]);
  });
});
it('합의가 들어가지 않은 화면은 알리고, 정해지지 않은 글은 빠졌다고 알리지 않되 옛 표시도 남기지 않는다', () => {
  const settle = (status: NoteText['status'], shownOn: string[]) => {
    const [n] = settleShown(
      [{ ...text({ status, screens: ['list', 'form'] }), id: 'n1' }],
      [screen('list', []), screen('form', [])],
      { a1: [{ note: 'n1', screens: shownOn, reason: '' }] }
    );
    return [n!.shown, n!.reason];
  };
  expect(settle('합의', ['list'])).toEqual(['일부만', '들어가지 않은 화면: form']);
  expect(settle('합의', ['list', 'form'])).toEqual(['시연에 있음', '']);
  expect(settle('미확정', [])).toEqual(['없음', '']);
  expect(settle('요청', ['list'])).toEqual(['일부만', '']);
});
it('고칠 조각이 정확히 한 번 나올 때만 바꾼다', () => {
  expect(
    applyEdits('a b b', [
      { old: 'a', new: '$&' },
      { old: 'b', new: 'c' },
      { old: '', new: 'z' },
    ])
  ).toEqual({
    code: '$& b b',
    missed: 2,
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
    // 합의한 글에서 나온 계산은 새 자료가 바꿀 수 없고, 새 규칙과 같은 계산은 부딪히지 않는다.
    const news = [rule({ code: '(db)=>2', refs: ['b1p9'] }), rule({ name: 'other' }), rule()];
    expect(contested([rule()], news, before)).toEqual([{ rule: news[0], note: 'n1' }]);
    // 아직 정하지 않은 글에서만 나온 계산은 새 자료로 정할 수 있다.
    expect(contested([rule({ refs: ['a1i2q1'] })], news, before)).toEqual([]);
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
  it('개발자가 요청하면 바꾸고 이전 근거도 남긴다', () => {
    const notes = mergeNotes(before, changed, 1, true);
    expect(notes[0]).toMatchObject({ text: '번호로 찾는다', refs: ['a1i1q1', 'b1p1'] });
    expect(mergeRules([rule()], [rule({ code: '(db)=>2' })], () => false)[0]!.code).toBe('(db)=>2');
  });
});
it('바뀐 화면만 알리고, 함께 쓰는 앞부분이 바뀐 것은 따로 구분한다', () => {
  const both = [screen('list', []), screen('detail', [])];
  const code = "const D=Demo,x=1;D.screen('list',()=>1);D.screen('detail',()=>2)";
  expect(changedScreens(code, code, both)).toEqual({ shared: false, screens: [] });
  expect(changedScreens(code, code.replace('()=>2', '()=>3'), both)).toEqual({
    shared: false,
    screens: [both[1]],
  });
  expect(changedScreens(code, code.replace('x=1', 'x=2'), both)).toEqual({
    shared: true,
    screens: [],
  });
  expect(changedScreens(undefined, code, both)).toEqual({ shared: false, screens: both });
});
