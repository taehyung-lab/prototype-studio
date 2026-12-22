import { describe, expect, it } from 'vitest';
import { applyMinutes, minutesPlan } from './ai-work';
import { unresolvedPoints } from './decision';
import { evidenceWarning } from './generation-input';
import { makeMeeting, version, type Meeting, type Source } from './meeting';
import { preparePresentation } from './presentation';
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
