import { describe, expect, it } from 'vitest';
import { applyMinutes, demoCall, minutesPlan } from './ai-work';
import { unresolvedPoints } from './decision';
import { evidenceWarning } from './generation-input';
import { makeMeeting, version, type Meeting, type Source } from './meeting';
import { preparePresentation } from './presentation';
import { emptyDraft } from './revision';
import { trackingHtml } from './tracking-html';

// 묶음에서 찾은 합의와 충돌이 합치기에서 사라지면 알리고, 제대로 합친 것은 막지 않는지 본다.
type Found = Record<string, unknown> & { text: string };
const point = (text: string, ref: string, rest: object = {}): Found => ({
  id: '',
  text,
  refs: [ref],
  status: '합의',
  scope: '반영',
  owner: '',
  conflict: '',
  plan: { state: '', note: '', refs: [] },
  ...rest,
});
const result = (...points: Found[]) => ({
  title: '가상',
  summary: '정리',
  tasks: '',
  questions: '',
  teams: [],
  points,
});
const long: Source = {
  name: '회의',
  body: '좌석 선택\n' + ('가'.repeat(980) + '\n').repeat(170) + '취소는 금지',
};
const empty = (sources: Source[]): Meeting => ({
  ...makeMeeting('가상', '2026-01-01', sources),
  points: [],
});
/** 전체 분석, 또는 이미 있던 자료 뒤에 같은 자료를 더해 바뀐 것만 읽는 분석. */
const modes = [
  ['전체 분석', 0],
  ['바뀐 자료만', 1],
] as const;
function merged(from: number, sections: Found[][], answer: Found[]) {
  const m = empty(from ? [{ name: '이전', body: '인사' }, long] : [long]);
  const shift = (p: Found) => ({
    ...p,
    refs: (p.refs as string[]).map((r) => r.replace('S1:', 'S' + (from + 1) + ':')),
  });
  const plan = minutesPlan(m, from);
  const parts = sections.map((s, i) =>
    plan.parts[Math.min(i, 1)]!.call.read(result(...s.map(shift)))
  );
  const call = plan.merge!(parts);
  const next = applyMinutes(m, call.read(result(...answer.map(shift))), from);
  const find = (text: string) => next.points.find((p) => p.text === text);
  return { call, next, find, open: unresolvedPoints(next.points).map((p) => p.text) };
}

describe.each(modes)('묶음 합치기 · %s', (_, from) => {
  const seat = point('좌석 선택', 'S1:1');
  const ban = point('취소는 금지', 'S1:172');
  it('합의가 통째로 빠지면 되살려 확인받는다', () => {
    const { open, find, next } = merged(from, [[seat], [ban]], [seat]);
    expect(next.points).toHaveLength(2);
    expect(open).toEqual(['취소는 금지']);
    expect(find('취소는 금지')!.review).toContain('합친 결과에서 빠짐');
    expect(find('좌석 선택')!.review).toBeUndefined();
  });
  it.each([['취소는 금지'], ['좌석 환불'], ['좌석 선택 취소']])(
    '같은 줄에 있던 다른 결정 ‘%s’을 남은 항목에 합친 것으로 보지 않는다',
    (text) => {
      const { open } = merged(from, [[seat, point(text, 'S1:1')], []], [seat]);
      expect(open).toEqual([text]);
    }
  );
  it('합쳤다고 했지만 뜻이 남지 않은 항목은 확인받는다', () => {
    for (const lost of [
      point('좌석 선택 불가', 'S1:172'),
      point('좌석 선택 5개까지', 'S1:172'),
      point('좌석 선택', 'S1:172', { scope: '제외' }),
    ]) {
      const { open, find } = merged(from, [[seat], [lost]], [{ ...seat, from: ['1-1', '2-1'] }]);
      expect(open).toEqual(['좌석 선택']);
      expect(find('좌석 선택')!.review).toContain(lost.text);
    }
  });
  it('합쳤다고 했지만 낱말이 하나도 남지 않은 결정은 따로 되살린다', () => {
    const { open } = merged(from, [[seat], [ban]], [{ ...seat, from: ['1-1', '2-1'] }]);
    expect(open).toEqual(['취소는 금지']);
  });
  it('묶음에서 찾은 충돌이나 합의 상태가 조용히 사라지면 확인받는다', () => {
    const clash = { ...seat, conflict: '두 자리와 네 자리로 의견이 다름' };
    const lost = merged(from, [[clash], []], [{ ...seat, from: ['1-1'] }]);
    expect(lost.find('좌석 선택')!.review).toContain('두 자리와 네 자리로');
    const lowered = merged(from, [[seat], []], [{ ...seat, status: '미확정', from: ['1-1'] }]);
    expect(lowered.find('좌석 선택')!.question).toContain('묶음에서는 합의');
  });
  it('문구가 같은 다른 항목으로 충돌 표시가 번지지 않는다', () => {
    const clash = {
      ...point('좌석 선택', 'S1:172', { id: 'R9' }),
      conflict: '네 자리까지라는 말도 있음',
    };
    for (const answer of [
      [seat, clash],
      [clash, seat],
      [seat, { ...clash, conflict: '' }],
      [seat],
    ]) {
      const { next } = merged(
        from,
        [[{ ...seat, id: 'R3' }], [clash]],
        [...answer.map((p) => (p === seat ? { ...seat, id: 'R3' } : p))]
      );
      expect(next.points).toHaveLength(2);
      const at = (line: number) => next.points.find((p) => p.refs?.join().endsWith(':' + line))!;
      expect(at(1).review).toBeUndefined();
      expect(at(172).review).toContain('네 자리까지');
    }
    // 번호가 아직 없는 항목은 근거 줄로 가린다.
    const unnumbered = { ...clash, id: '' };
    const { next } = merged(from, [[seat], [unnumbered]], [seat, { ...unnumbered, conflict: '' }]);
    const marked = next.points
      .filter((p) => p.review)
      .map((p) => p.refs!.map((r) => r.split(':')[1]));
    expect(marked).toEqual([['172']]);
  });
  it('같은 결정을 제대로 합치면 막지 않고 근거를 모두 잇는다', () => {
    const again = point('좌석을 선택', 'S1:172');
    const wordy = point('예매 화면에서 좌석을 선택한다', 'S1:172');
    const ref = (n: number) => 'S' + (from + 1) + ':' + n;
    for (const [second, claim] of [
      [again, { from: ['1-1', '2-1'] }],
      [again, {}],
      [wordy, { from: ['1-1', '2-1'] }],
    ] as const) {
      const { open, next } = merged(from, [[seat], [second]], [{ ...seat, ...claim }]);
      expect(open).toEqual([]);
      expect(next.points).toHaveLength(1);
      expect(next.points[0]!.refs).toEqual([ref(1), ref(172)]);
    }
  });
  const both = { from: ['1-1', '2-1'] };
  /** 확인할 항목이 남아 시연 요청을 만들지 못한다. */
  const blocked = ({ next }: ReturnType<typeof merged>) =>
    expect(() => demoCall(next, emptyDraft, true)).toThrow('확인');
  it('합치면서 묶음에 없던 숫자를 더하면 확인받는다', () => {
    const two = [point('최대 2장', 'S1:1')];
    const again = [point('최대 2장', 'S1:172')];
    for (const claim of [both, {}]) {
      const added = merged(from, [two, again], [point('최대 2장 또는 5장', 'S1:1', claim)]);
      expect(added.open).toContain('최대 2장 또는 5장');
      expect(added.find('최대 2장 또는 5장')!.review).toContain('5');
      blocked(added);
    }
    // 요청만 있던 숫자를 합의에 섞은 것도 같다.
    const asked = [point('최대 5장', 'S1:172', { status: '요청 기록' })];
    const mixed = merged(from, [two, asked], [point('최대 2장 또는 5장', 'S1:1', both)]);
    expect(mixed.open).toEqual(['최대 2장 또는 5장']);
    // 어느 묶음에도 없던 합의.
    const made = merged(from, [two, []], [...two, point('대기 30분', 'S1:172')]);
    expect(made.open).toEqual(['대기 30분']);
  });
  it('묶음마다 있던 숫자를 모으거나 쉼표만 다르게 적은 통합은 막지 않는다', () => {
    const split = merged(
      from,
      [[point('좌석 최대 2장', 'S1:1')], [point('좌석 하루 3회', 'S1:172')]],
      [point('좌석 최대 2장, 하루 3회', 'S1:1', both)]
    );
    expect(split.open).toEqual([]);
    const price = merged(
      from,
      [[point('요금 5000원', 'S1:1')], [point('요금 5,000원', 'S1:172')]],
      [point('요금 5,000원', 'S1:1', both)]
    );
    expect(price.open).toEqual([]);
    expect(price.next.points).toHaveLength(1);
  });
  it('번호가 다른 요구사항은 합쳤다고 답해도 각각 남긴다', () => {
    const third = { ...seat, id: 'R3' };
    const ninth = point('좌석 선택', 'S1:172', { id: 'R9' });
    for (const id of ['R3', 'R9', ''])
      for (const claim of [both, {}]) {
        // AI가 두 항목의 근거까지 모두 적은 답이다. from이 없으면 자기 근거만 적었다고 본다.
        const refs = 'from' in claim ? ['S1:1', 'S1:172'] : id === 'R9' ? ['S1:172'] : ['S1:1'];
        const split = merged(from, [[third], [ninth]], [{ ...seat, id, refs, ...claim }]);
        const lines = split.next.points.map((p) => p.refs!.map((r) => r.split(':')[1]).join());
        expect(lines.sort()).toEqual(['1', '172']);
        expect(split.open).toHaveLength(1);
        blocked(split);
      }
    // 번호 없이 합친 항목은 문구가 가장 가까운 요구사항으로 본다.
    const cancel = { ...ninth, text: '좌석 취소' };
    const { find, open } = merged(from, [[cancel], [third]], [{ ...seat, ...both }]);
    expect(open).toEqual(['좌석 취소']);
    expect(find('좌석 선택')!.refs).toEqual(['S' + (from + 1) + ':1']);
  });
  it('같은 번호라도 낱말이 하나도 남지 않으면 확인받는다', () => {
    const lost = merged(
      from,
      [[{ ...seat, id: 'R3' }], [point('창구 환불', 'S1:172', { id: 'R3' })]],
      [{ ...seat, id: 'R3', ...both }]
    );
    expect(lost.open).toEqual(['좌석 선택']);
    expect(lost.find('좌석 선택')!.review).toContain('창구 환불');
  });
  it.each([
    '선택할 수 없다',
    '선택 금지',
    '선택 불가',
    '선택하지 않는다',
    '선택 못한다',
    '선택 제외',
    '선택 말고',
  ])('반대 표현 ‘%s’을 지우고 합치면 확인 전에는 시연을 만들지 못한다', (words) => {
    const allow = { ...seat, id: 'R3' };
    const deny = point('좌석 ' + words, 'S1:172', { id: 'R3' });
    for (const [first, second, whole] of [
      [allow, deny, allow],
      [allow, deny, deny],
    ] as const) {
      const result = merged(from, [[first], [second]], [{ ...whole, ...both }]);
      expect(result.open).toEqual([whole.text]);
      expect(result.next.points[0]!.review).toContain('허용과 금지가 다름');
      blocked(result);
    }
  });
  const cancel = point('좌석 취소', 'S1:172', { from: ['2-1'] });
  /** 시연 요청에 실제로 들어가는 요구사항. */
  const asked = ({ next }: ReturnType<typeof merged>) =>
    (demoCall(next, emptyDraft, true).input.meeting as Meeting).points.map((p) => p.text);
  it.each([
    ['요청 기록', '제외'],
    ['요청 기록', '보류'],
    ['요청 기록', '결정 필요'],
    ['요청 기록', '반영'],
    ['미확정', '반영'],
    ['확인·공유', '반영'],
    ['합의', '제외'],
    ['합의', '보류'],
    ['합의', '결정 필요'],
  ])('묶음에서 %s·%s인 항목을 합의·반영으로 올리면 확인 전에는 시연을 막는다', (status, scope) => {
    const out = { ...seat, status, scope };
    for (const claim of [{ from: ['1-1'] }, {}]) {
      const raised = merged(from, [[out], [cancel]], [{ ...seat, ...claim }, cancel]);
      expect(raised.open).toEqual(['좌석 선택']);
      expect(raised.find('좌석 선택')!.review).toContain(
        status === '합의' ? '개발 처리가 ' + scope + '에서 반영으로 바뀜' : status + '·' + scope
      );
      blocked(raised);
      // 묶음의 상태를 그대로 돌려주면 막지 않고 시연에서만 뺀다.
      const same = merged(from, [[out], [cancel]], [{ ...out, ...claim }, cancel]);
      expect(same.open).toEqual([]);
      expect(same.find('좌석 선택')!.question).toBeUndefined();
      expect(asked(same)).toEqual(['좌석 취소']);
    }
  });
  it('시연 대상이 아닌 묶음 항목을 문구를 바꿔 올리거나 합의에 끼워 넣어도 확인받는다', () => {
    const out = point('좌석 선택 요청', 'S1:1', { status: '요청 기록', scope: '제외' });
    const plain = { ...out, scope: '반영' };
    const joined = point('좌석 취소, 좌석 선택', 'S1:172');
    for (const [item, whole] of [
      [out, { ...seat, from: ['1-1'] }],
      // 연결을 적지 않아 어느 묶음에서 왔는지 모르는 합의.
      [out, seat],
      [out, { ...joined, ...both }],
      [plain, { ...joined, ...both }],
      [
        { ...plain, id: 'R3' },
        { ...joined, id: 'R9', ...both },
      ],
      [plain, { ...joined, refs: ['S1:1', 'S1:172'], from: ['2-1'] }],
    ] as const) {
      const rest = 'id' in whole && whole.id === 'R9' ? { ...cancel, id: 'R9' } : cancel;
      const result = merged(
        from,
        [[item], [rest]],
        whole.text === seat.text ? [whole, cancel] : [whole]
      );
      expect(result.open).toEqual([whole.text]);
      blocked(result);
    }
  });
  it('방향만 합의한 항목을 합의로 올리면 확인받는다', () => {
    const rough = { ...seat, status: '방향만 합의' };
    const raised = merged(from, [[rough], []], [{ ...seat, from: ['1-1'] }]);
    expect(raised.open).toEqual(['좌석 선택']);
    // 어느 묶음에도 없던 항목은 방향만 합의여도 시연에 넣지 않는다.
    const made = merged(
      from,
      [[seat], []],
      [seat, { ...rough, text: '대기 안내', refs: ['S1:172'] }]
    );
    expect(made.open).toEqual(['대기 안내']);
    const settled = merged(
      from,
      [[rough], [{ ...seat, refs: ['S1:172'] }]],
      [{ ...seat, ...both }]
    );
    expect(settled.open).toEqual([]);
  });
  it('요청이 다른 묶음에서 합의됐거나, 제외한 항목이 빠졌거나 제외로 남으면 막지 않는다', () => {
    const request = point('좌석 선택', 'S1:1', { status: '요청 기록', scope: '결정 필요' });
    const agreed = { ...seat, refs: ['S1:172'] };
    const settled = merged(from, [[request], [agreed]], [{ ...agreed, ...both }]);
    expect(settled.open).toEqual([]);
    expect(asked(settled)).toEqual(['좌석 선택']);
    const out = { ...request, scope: '제외' };
    for (const answer of [[cancel], [cancel, out], [{ ...out, from: ['1-1'] }, cancel]]) {
      const result = merged(from, [[out], [cancel]], answer);
      expect(result.open).toEqual([]);
      expect(asked(result)).toEqual(['좌석 취소']);
    }
    // 같은 줄에 있던 요청을 끼워 넣지 않았으면 합의만 남긴다.
    const line = merged(from, [[{ ...request, text: '좌석 환불' }, seat], []], [seat]);
    expect(line.open).toEqual([]);
    // 뺀 요청을 다른 묶음의 합의와 합친 것은 서로 다른 결정이므로 고르게 한다.
    for (const scope of ['제외', '보류']) {
      const clash = merged(from, [[{ ...out, scope }], [agreed]], [{ ...agreed, ...both }]);
      expect(clash.open).toEqual(['좌석 선택']);
      blocked(clash);
    }
  });
  it('뜻이 일부 줄어든 통합은 막지 않고 확인할 내용으로 남긴다', () => {
    const wordy = point('예매 화면에서 좌석을 선택한다', 'S1:172');
    const { next } = merged(from, [[seat], [wordy]], [{ ...seat, from: ['1-1', '2-1'] }]);
    expect(next.points[0]!.question).toContain('예매 화면에서 좌석을 선택한다');
  });
  it('여러 묶음이 함께 잃은 같은 결정은 한 번만 되살린다', () => {
    const { next } = merged(from, [[seat, ban], [ban]], [seat]);
    expect(next.points.map((p) => p.text)).toEqual(['좌석 선택', '취소는 금지']);
  });
  it('묶음 항목마다 번호를 붙여 보내고 요청만 있던 항목은 되살리지 않는다', () => {
    const asked = point('알림 요청', 'S1:172', { status: '요청 기록' });
    const { call, next } = merged(from, [[seat], [asked]], [seat]);
    expect(JSON.stringify(call.input.sections)).toContain('"key":"2-1"');
    expect(next.points).toHaveLength(1);
  });
});

it('바뀐 자료만 읽을 때 합치기가 그대로 돌려준 이전 결정은 막지 않는다', () => {
  const old: Source = { name: '이전', body: '최대 4장' };
  const m = applyMinutes(empty([old]), result(point('최대 4장', 'S1:1')) as never);
  const [before] = m.points;
  const plan = minutesPlan({ ...m, sources: [old, long] }, 1);
  const seat = point('좌석 선택', 'S2:1');
  const answer = (text: string) =>
    applyMinutes(
      { ...m, sources: [old, long] },
      plan.merge!([
        plan.parts[0]!.call.read(result(seat)),
        plan.parts[1]!.call.read(result()),
      ]).read(result(seat, point(text, 'S1:1', { id: before!.id }))),
      1
    );
  expect(unresolvedPoints(answer('최대 4장').points)).toEqual([]);
  expect(unresolvedPoints(answer('최대 6장').points)).toHaveLength(1);
});

describe('일부 범위만 읽은 시연의 표시', () => {
  const source: Source = { name: '회의', body: '좌석 선택' };
  const partial = () => {
    const m = applyMinutes(empty([source]), result(point('좌석 선택', 'S1:1')) as never);
    const unread = ['요금.xlsx · 반복 값 40줄'];
    m.analysis = { state: 'done', at: '', sourceCount: 1, unread };
    m.versions = [{ ...version(m, '', 'check', false), source: '<main></main>' }];
    return m;
  };
  it('근거가 모두 이어져도 앱, 시연본 HTML, 모든 전달 문서에 확인하지 않은 범위를 적는다', () => {
    const m = partial();
    expect(evidenceWarning(m, m.versions[0]!)).toMatch(/^일부 범위만 분석/);
    expect(trackingHtml(m, 1)).toContain('요금.xlsx · 반복 값 40줄');
    const { files } = preparePresentation(m, 1);
    for (const [name, text] of Object.entries(files))
      expect(text, name).toContain('일부 범위만 분석');
    expect(files['시연진행자료.md']).toContain('요금.xlsx · 반복 값 40줄');
  });
  it('나중에 전체를 다시 분석해도 그때 만든 시연의 표시는 그대로다', () => {
    const m = partial();
    m.analysis = { state: 'done', at: '', sourceCount: 1 };
    expect(evidenceWarning(m, m.versions[0]!)).toMatch(/^일부 범위만 분석/);
    const whole = { ...version(m, '', 'check', false), source: '' };
    expect(evidenceWarning(m, whole)).toBe('');
  });
});
