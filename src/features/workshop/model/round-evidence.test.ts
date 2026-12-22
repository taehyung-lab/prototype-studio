import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import type { minutes } from './ai-schema';
import { layoutHtml } from './layout-html';
import { makeMeeting, version, type Meeting, type Point, type Source } from './meeting';
import { organizeMinutes } from './organize-minutes';
import { inDemo } from './requirements';
import { emptyDraft, reviewRequest } from './revision';

// 가상 예매 회의. 1차에서 4매로 정하고 2차에서 2매로 바꾼다.
const minutesDoc: Source = {
  name: '10월 회의록',
  kind: '회의록',
  round: 1,
  body: [
    '합의: 공연 등록 화면을 둔다.',
    '예약 취소는 불가하다.',
    '합의: 1인당 예매는 최대 4매다.',
    '검토 예정: 취소 수수료율은 정산팀이 정한다.',
  ].join('\n'),
};
const seats: Source = {
  name: '좌석 등급표.xlsx',
  kind: '기타',
  round: 1,
  body: '좌석\n좌석번호\t등급\t가격\nA-101\tVIP\t137,000\nC-315\tS\t66,000',
};
const second: Source = {
  name: '시연 회의록',
  kind: '회의록',
  round: 2,
  body: '합의: 1인당 예매를 최대 2매로 줄인다.\n운영팀: 취소 버튼은 목록에 있어야 한다.',
};
const noPlan = { state: '' as const, note: '', refs: [] };
type Row = z.infer<typeof minutes>['points'][number];
const row = (id: string, text: string, refs: string[], extra: Partial<Row> = {}): Row => ({
  id,
  text,
  refs,
  status: '합의',
  scope: '반영',
  owner: '',
  conflict: '',
  plan: noPlan,
  ...extra,
});
const agreed = (id: string, text: string, refs: string[], extra: Partial<Point> = {}): Point => ({
  id,
  text,
  refs,
  status: '합의',
  scope: '반영',
  ...extra,
});
function meeting(points: Point[], sources = [minutesDoc, seats, second]): Meeting {
  return { ...makeMeeting('가상 예매', '2026-12-22', sources), points };
}
function organize(m: Meeting, points: Row[]): Meeting {
  const result = { title: '가상 예매', summary: '', tasks: '', questions: '', teams: [], points };
  return { ...m, ...organizeMinutes(m, result, true) };
}
const four = agreed('R1', '1인당 예매는 최대 4매다', ['S1:3']);
const two = row('R1', '1인당 예매는 최대 2매다', ['S3:1', 'S1:3'], {
  quote: '최대 2매로 줄인다',
  conflict: '1차의 4매를 2매로 바꾸기로 했다',
});

describe('다음 회의가 바꾼 결정의 재확인', () => {
  it('기존 문구와 근거가 함께 바뀌면 이전 문구를 유지하고 제안과 인용을 따로 남긴다', () => {
    const m = organize(meeting([agreed('R1', '공연 등록', ['S1:1'])]), [
      row('R1', '예약 취소 가능', ['S1:2'], { quote: '예약 취소는 불가하다.' }),
    ]);
    expect(m.points[0]).toMatchObject({
      text: '공연 등록',
      refs: ['S1:1'],
      proposal: { text: '예약 취소 가능', refs: ['S1:2'], quote: '예약 취소는 불가하다.' },
    });
    expect(m.points[0]!.review).toBeTruthy();
    expect(inDemo(m.points[0]!)).toBe(false);
  });

  it('개발자가 확인한 항목도 새 제안이나 충돌이 오면 다시 확인할 때까지 시연에서 뺀다', () => {
    const decided = { ...four, decidedByDeveloper: true };
    const m = organize(meeting([decided]), [two]);
    expect(m.points[0]).toMatchObject({
      text: '1인당 예매는 최대 4매다',
      review: expect.stringContaining('1차의 4매를 2매로 바꾸기로 했다'),
      proposal: { text: '1인당 예매는 최대 2매다' },
    });
    expect(inDemo(m.points[0]!)).toBe(false);
    // 근거 줄이 같아도 개발자가 정한 문구와 다른 제안은 조용히 버리지 않는다.
    const same = organize(meeting([decided]), [row('R1', '1인당 예매는 최대 2매다', ['S1:3'])]);
    expect(same.points[0]!.proposal?.text).toBe('1인당 예매는 최대 2매다');
    expect(inDemo(same.points[0]!)).toBe(false);
  });

  it('같은 근거의 표현만 다듬은 항목은 막지 않는다', () => {
    const m = organize(meeting([four]), [row('R1', '한 사람은 네 매까지 예매한다', ['S1:3'])]);
    expect(m.points[0]).toMatchObject({ text: '한 사람은 네 매까지 예매한다' });
    expect(m.points[0]!.review).toBeUndefined();
    expect(inDemo(m.points[0]!)).toBe(true);
  });

  it('정하지 못한 질문은 결정 필요에 남기고 생성을 막지 않는다', async () => {
    const m = organize(meeting([four]), [
      row('R1', four.text, ['S1:3']),
      row('', '취소 수수료율', ['S1:4'], {
        status: '미확정',
        scope: '결정 필요',
        conflict: '수수료율이 정해지지 않았다',
      }),
    ]);
    expect(m.points[1]!.review).toBeUndefined();
    const { decisionGroups, trackingRows } = await import('./tracking');
    const [group] = decisionGroups(trackingRows(m.points, m.sources));
    expect(group!.items[0]).toMatchObject({ id: 'R2', question: '수수료율이 정해지지 않았다' });
  });

  it('개발 처리 변경 제안에도 충돌 이유를 함께 남긴다', () => {
    const m = organize(meeting([agreed('R1', '상세에 취소 버튼', ['S1:2'])]), [
      row('R1', '상세에 취소 버튼', ['S1:2'], {
        status: '미확정',
        scope: '결정 필요',
        conflict: '운영팀은 목록에서 누르기를 원한다',
      }),
    ]);
    expect(m.points[0]!.review).toContain('반영 → 결정 필요');
    expect(m.points[0]!.review).toContain('운영팀은 목록에서 누르기를 원한다');
  });

  it('확인하지 않은 제안은 다음 정리에서 충돌이 다시 나오지 않아도 사라지지 않는다', () => {
    const once = organize(meeting([four]), [two]);
    const again = organize(once, [row('R1', four.text, ['S1:3'])]);
    expect(again.points[0]!.review).toBeTruthy();
    expect(inDemo(again.points[0]!)).toBe(false);
  });

  it('재정리가 이전 문구로 돌아가도 고르지 않은 제안과 근거, 인용을 보존한다', async () => {
    const { resolvePoint } = await import('./decision');
    const third: Source = { ...second, round: 3, body: '합의: 예매는 다시 최대 4매로 한다.' };
    const sources = [minutesDoc, seats, second, third];
    const once = organize(meeting([four], sources), [two]);
    const proposal = once.points[0]!.proposal;
    for (const back of [
      row('R1', four.text, ['S1:3']),
      row('R1', four.text, ['S3:1'], { quote: '최대 2매로 줄인다' }),
      row('R1', four.text, ['S1:3'], { quote: '없는 문장', conflict: '문구가 서로 다르다' }),
      row('R1', '한 사람은 네 매까지 예매한다', ['S1:3']),
      row('R1', two.text, ['S3:1'], { quote: '없는 문장' }),
    ]) {
      const again = organize(once, [back]).points[0]!;
      expect(again.text).toBe(four.text);
      expect(again.proposal).toEqual(proposal);
      expect(again.review).toContain('1차의 4매를 2매로 바꾸기로 했다');
      if (back.conflict) expect(again.review).toContain(back.conflict);
      expect(resolvePoint(again, 'adopt')).toMatchObject({ text: two.text, refs: two.refs });
    }
    // 이전 내용을 지지하는 새 근거는 제안을 덮지 않고 이유에 보탠다. 같은 정리를 되풀이해도 늘지 않는다.
    const support = row('R1', four.text, ['S4:1']);
    const supported = organize(once, [support]);
    expect(supported.points[0]!.proposal).toEqual(proposal);
    expect(supported.points[0]!.review).toContain('S4:1');
    expect(organize(supported, [support]).points[0]!.review).toBe(supported.points[0]!.review);
    // 새 근거가 있는 다른 제안은 바꿔 보여 준다.
    const newer = organize(once, [row('R1', '1인당 예매는 최대 3매다', ['S4:1'])]).points[0]!;
    expect(newer.proposal).toMatchObject({ text: '1인당 예매는 최대 3매다', refs: ['S4:1'] });
  });

  it('채택한 결정도 개발자 결정이라 같은 근거의 다른 문구가 확인 없이 덮지 못한다', async () => {
    const { resolvePoint } = await import('./decision');
    const pending = organize(meeting([four]), [two]);
    const adopted = { ...pending, points: pending.points.map((p) => resolvePoint(p, 'adopt')) };
    expect(adopted.points[0]!.decidedByDeveloper).toBe(true);
    const back = organize(adopted, [row('R1', four.text, ['S3:1'], { quote: '최대 2매로 줄인다' })])
      .points[0]!;
    expect(back).toMatchObject({ text: two.text, proposal: { text: four.text } });
    expect(inDemo(back)).toBe(false);
    expect(inDemo(organize(adopted, [two]).points[0]!)).toBe(false);
    const { conflict: _conflict, ...same } = two;
    expect(inDemo(organize(adopted, [{ ...same, conflict: '' }]).points[0]!)).toBe(true);
  });

  it('채택·유지·제외가 생성 입력과 추적표, 진행 자료에 같은 결과로 이어진다', async () => {
    const { resolvePoint, unresolvedPoints } = await import('./decision');
    const { preparePresentation } = await import('./presentation');
    const { trackingRows } = await import('./tracking');
    const pending = organize(meeting([four]), [two]);
    expect(unresolvedPoints(pending.points)).toHaveLength(1);
    const adopt = {
      ...pending,
      points: pending.points.map((p) => resolvePoint(p, 'adopt')),
    };
    expect(unresolvedPoints(adopt.points)).toHaveLength(0);
    const sent = reviewRequest(adopt, emptyDraft, 'check', false);
    expect(sent.meeting.points.map((p) => p.text)).toEqual(['1인당 예매는 최대 2매다']);
    const v = version(adopt, '', 'check', false);
    const done = { ...adopt, versions: [v] };
    expect(trackingRows(done.points, done.sources, v)[0]).toMatchObject({
      text: '1인당 예매는 최대 2매다',
      shown: true,
      areas: ['요구사항 1'],
    });
    const files = preparePresentation(done, 1).files;
    expect(files['시연진행자료.md']).toContain('R1 1인당 예매는 최대 2매다');
    expect(files['1차시연.html']).toContain('1인당 예매는 최대 2매다');

    const [keep] = pending.points.map((p) => resolvePoint(p, 'keep'));
    expect(keep).toMatchObject({ text: '1인당 예매는 최대 4매다', decidedByDeveloper: true });
    expect(inDemo(keep!)).toBe(true);
    const [out] = pending.points.map((p) => resolvePoint(p, 'exclude'));
    expect(out!.review).toBeUndefined();
    expect(inDemo(out!)).toBe(false);
  });
});

describe('결정과 근거의 짝', () => {
  const plan: Source = {
    ...second,
    round: 3,
    body: '시연은 금요일 오후에 한다.\n합의: 예매 화면을 둔다.',
  };
  const sources = [minutesDoc, seats, second, plan];
  const old = { quote: '최대 4매' };
  const pendingTwo = () => organize(meeting([four], sources), [two]);
  const adopt = async (m: Meeting) => {
    const { resolvePoint } = await import('./decision');
    return { ...m, points: m.points.map((p) => resolvePoint(p, 'adopt')) };
  };
  const sentLines = (m: Meeting) =>
    reviewRequest(m, emptyDraft, 'check', false).evidence.flatMap((e) => e.lines);

  it('고르지 않은 제안이 이전·빈·섞인 근거로 다시 와도 처음 근거와 인용으로 채택한다', async () => {
    for (const [refs, extra] of [
      [['S1:3'], old],
      [[], { status: '미확정' as const }],
      [['S9:9'], {}],
      [['S1:3', 'S4:1'], old],
      [['S4:1', 'S1:3'], { quote: '시연은 금요일' }],
    ] as [string[], Partial<Row>][]) {
      const again = organize(pendingTwo(), [row('R1', two.text, refs, extra)]);
      const { proposal, review } = again.points[0]!;
      expect(proposal!.refs!.slice(0, 2)).toEqual(['S3:1', 'S1:3']);
      expect(proposal!.quote).toBe('최대 2매로 줄인다');
      expect(review).toContain('1차의 4매를 2매로 바꾸기로 했다');
      // 이전 근거만 댄 결과로는 제안의 상태나 개발 처리도 바꾸지 않는다.
      if (!refs.includes('S4:1')) expect(proposal).toEqual(pendingTwo().points[0]!.proposal);
      const lines = sentLines(await adopt(again));
      expect(lines).toContain('S3:1 합의: 1인당 예매를 최대 2매로 줄인다.');
      expect(lines.join()).not.toContain('최대 4매');
    }
  });

  it('섞여 온 이전 결정의 줄은 제안의 근거에 더하지 않는다', () => {
    const once = organize(meeting([four], sources), [{ ...two, refs: ['S3:1'] }]);
    const [p] = organize(once, [row('R1', two.text, ['S1:3', 'S4:1'], old)]).points;
    expect(p!.proposal!.refs).toEqual(['S3:1', 'S4:1']);
  });

  it('이전 근거만 있던 제안은 새 근거를 찾으면 그 근거로 바꾼다', () => {
    const m = organize(meeting([{ ...four, decidedByDeveloper: true }]), [
      row('R1', two.text, ['S1:3'], { conflict: '문구가 다르다' }),
    ]);
    const [p] = organize(m, [{ ...two, conflict: '' }]).points;
    expect(p!.proposal).toMatchObject({ refs: two.refs, quote: two.quote });
  });

  it('채택한 결정은 같은 문구가 이전·빈·섞인 근거로 다시 와도 근거를 잃지 않는다', async () => {
    const adopted = await adopt(pendingTwo());
    for (const [refs, extra] of [
      [['S1:3'], old],
      [[], {}],
      [['S9:9'], {}],
      [['S1:3', 'S4:1'], old],
    ] as [string[], Partial<Row>][]) {
      const again = organize(adopted, [row('R1', two.text, refs, extra)]);
      const p = again.points[0]!;
      expect(p).toMatchObject({ text: two.text, status: '합의', decidedByDeveloper: true });
      expect(p.refs!.slice(0, 2)).toEqual(['S3:1', 'S1:3']);
      expect(inDemo(p)).toBe(true);
      expect(sentLines(again)).toContain('S3:1 합의: 1인당 예매를 최대 2매로 줄인다.');
      expect(sentLines(again).join()).not.toContain('최대 4매');
      // 새 근거는 결정의 근거 뒤에 더하고, 더해졌다는 것을 추적표에서 보게 한다.
      expect(p.refs!.includes('S4:1')).toBe(refs.includes('S4:1'));
      if (refs.includes('S4:1')) expect(p.question).toContain('S4:1 시연은 금요일');
    }
  });

  it('인용이 틀리거나 개발 처리만 바꾸자는 같은 문구의 제안을 채택해도 결정의 근거를 유지한다', async () => {
    const adopted = await adopt(pendingTwo());
    for (const next of [
      row('R1', two.text, ['S3:1'], { quote: '없는 문장' }),
      row('R1', two.text, ['S1:3'], { ...old, scope: '제외' }),
    ]) {
      const again = organize(adopted, [next]);
      expect(inDemo(again.points[0]!)).toBe(false);
      expect((await adopt(again)).points[0]!.refs).toEqual(['S3:1', 'S1:3']);
    }
  });

  it('제안의 첫 근거가 이전 결정의 줄이어도 새 근거가 있으면 이전 줄은 보내지 않는다', async () => {
    const mixed = organize(meeting([four], sources), [{ ...two, refs: ['S1:3', 'S3:1'], ...old }]);
    expect(sentLines(await adopt(mixed))).toEqual(['S3:1 합의: 1인당 예매를 최대 2매로 줄인다.']);
    // 다시 등록한 회의록의 같은 줄도 이전 결정의 줄이다. 그 줄뿐이면 근거를 비우지 않는다.
    const only = organize(meeting([four], [...sources, minutesDoc]), [
      { ...two, refs: ['S5:3'], ...old },
    ]);
    expect(sentLines(await adopt(only))).toEqual(['S5:3 합의: 1인당 예매는 최대 4매다.']);
    const copied = organize(meeting([four], [...sources, minutesDoc]), [
      { ...two, refs: ['S3:1', 'S5:3'] },
    ]);
    expect(sentLines(await adopt(copied))).toEqual(['S3:1 합의: 1인당 예매를 최대 2매로 줄인다.']);
  });

  it('결정을 되돌리면 되돌린 결정의 근거를 보내고, 근거 없이 보내지 않는다', async () => {
    const adopted = await adopt(pendingTwo());
    for (const refs of [['S1:3'], ['S1:3', 'S3:1']]) {
      const back = await adopt(organize(adopted, [row('R1', four.text, refs, old)]));
      expect(back.points[0]!.text).toBe(four.text);
      expect(sentLines(back)).toEqual(['S1:3 합의: 1인당 예매는 최대 4매다.']);
    }
    const supported = await adopt(organize(adopted, [row('R1', four.text, ['S1:3', 'S4:2'], old)]));
    expect(sentLines(supported)).toEqual([
      'S1:3 합의: 1인당 예매는 최대 4매다.',
      'S4:2 합의: 예매 화면을 둔다.',
    ]);
  });
});

describe('저장 전 선택', () => {
  it('고른 때의 현재 값, 제안, 근거가 하나라도 달라지면 선택하지 않은 것으로 본다', async () => {
    const { choiceFor, chooseFor } = await import('./decision');
    const p = organize(meeting([four]), [two]).points[0]!;
    const picked = chooseFor(p, 'adopt');
    // 저장소를 거치며 필드 순서가 바뀌어도 같은 내용이다.
    const reordered = Object.fromEntries(Object.entries(p).reverse()) as Point;
    expect(choiceFor(reordered, picked)).toBe('adopt');
    expect(choiceFor(p, undefined)).toBeUndefined();
    const proposal = p.proposal!;
    for (const changed of [
      { ...p, text: '최대 5매' },
      { ...p, status: '미확정' as const },
      { ...p, scope: '보류' as const },
      { ...p, refs: ['S1:1'] },
      { ...p, review: '새 충돌' },
      { ...p, proposal: undefined },
      { ...p, proposal: { ...proposal, text: '최대 1매' } },
      { ...p, proposal: { ...proposal, refs: ['S3:2'] } },
      { ...p, proposal: { ...proposal, quote: '줄인다' } },
      { ...p, proposal: { ...proposal, status: '미확정' as const } },
      { ...p, proposal: { ...proposal, scope: '보류' as const } },
    ])
      expect(choiceFor(changed, picked)).toBeUndefined();
  });
});

describe('고른 뒤에도 정할 내용이 남은 항목', () => {
  it('보류하거나 미정으로 채택하면 시연에서 빼고 이유를 결정 필요 질문으로 남긴다', async () => {
    const { resolvePoint } = await import('./decision');
    const m = organize(meeting([agreed('R1', '상세에 취소 버튼', ['S1:2'])]), [
      row('R1', '상세에 취소 버튼', ['S1:2'], {
        status: '미확정',
        scope: '결정 필요',
        conflict: '목록에서 누르기를 원한다',
      }),
    ]);
    for (const choice of ['adopt', 'exclude'] as const) {
      const p = resolvePoint(m.points[0]!, choice);
      expect(inDemo(p)).toBe(false);
      expect(p.review).toBeUndefined();
      expect(p.question).toContain('목록에서 누르기를 원한다');
    }
  });

  it('직접 넣은 미정 항목도 새 미정 제안을 채택하면 다시 넣기 전까지 시연에서 뺀다', async () => {
    const { resolvePoint } = await import('./decision');
    const before = agreed('R1', '상세에 취소 버튼', ['S1:2'], {
      status: '미확정',
      scope: '결정 필요',
      included: true,
    });
    // 바뀐 내용이 없는 정리는 개발자가 넣은 선택을 유지한다.
    const same = organize(meeting([before]), [
      row('R1', before.text, ['S1:2'], { status: '미확정', scope: '결정 필요' }),
    ]).points[0]!;
    expect(same.included).toBe(true);
    expect(inDemo(same)).toBe(true);

    const changed = organize(meeting([before]), [
      row('R1', '목록에 취소 버튼', ['S3:2'], {
        status: '미확정',
        scope: '결정 필요',
        conflict: '목록에서 누르기를 원한다',
      }),
    ]).points[0]!;
    const adopted = resolvePoint(changed, 'adopt');
    expect(adopted.text).toBe('목록에 취소 버튼');
    expect(inDemo(adopted)).toBe(false);
    expect(adopted.question).toContain('목록에서 누르기를 원한다');
    expect(inDemo({ ...adopted, included: true })).toBe(true);

    const kept = resolvePoint(changed, 'keep');
    expect(kept).toMatchObject({ text: '상세에 취소 버튼', included: true });
    expect(inDemo(kept)).toBe(true);
  });

  it('합의라면서 인용이 원문과 다르면 새 항목이라도 확인을 요구한다', () => {
    const m = organize(meeting([]), [row('', '정산', ['S1:4'], { quote: '없는 문장' })]);
    expect(m.points[0]).toMatchObject({ status: '미확정', refs: [] });
    expect(m.points[0]!.review).toContain('불일치');
  });

  it('요약만 바뀐 확인·공유 항목은 결정 필요 질문으로 만들지 않는다', () => {
    const shared = agreed('R1', '다음 회의 일정', ['S1:4'], { status: '확인·공유' });
    const m = organize(meeting([shared]), [
      row('R1', '다음 일정 공유', ['S3:2'], { status: '확인·공유' }),
    ]);
    expect(m.points[0]!.text).toBe('다음 일정 공유');
    expect(m.points[0]!.question).toBeUndefined();
  });
});

describe('다시 읽은 자료의 식별', () => {
  const page = 'https://www.notion.so/team/Doc-' + 'a'.repeat(32);
  const body = (text: string, extra = {}) => ({
    name: 'Notion 본문',
    kind: 'document' as const,
    link: page,
    body: text,
    ...extra,
  });
  it('내용이 같으면 같은 자료, 다르면 바뀐 자료이고 되돌아간 내용도 바뀐 것으로 본다', async () => {
    const { compareWithKnown, contentKey } = await import('./source-identity');
    const first: Source = { name: '회의록', kind: '합의서', link: page, body: '처음' };
    const later: Source = { ...first, body: '나중' };
    const short = { ...body('처음'), link: 'https://app.notion.com/p/' + 'a'.repeat(32) };
    expect(compareWithKnown([first], short).state).toBe('same');
    expect(compareWithKnown([first], body('나중'))).toEqual({ state: 'changed', kind: '합의서' });
    expect(compareWithKnown([first, later], body('처음')).state).toBe('changed');
    // 사용자가 등록하며 본문을 고쳤어도 원문이 그대로면 다시 더하지 않는다.
    const edited: Source = { ...first, body: '처음 일부', contentKey: contentKey('처음') };
    expect(compareWithKnown([edited], body('처음')).state).toBe('same');
    // 읽지 못해 주소만 남은 자료는 이번에 읽은 내용을 막지 않는다.
    expect(compareWithKnown([{ ...first, body: '' }], body('처음')).state).toBe('new');
  });
  it('같은 페이지의 첨부는 ID로, ID가 없던 이전 자료는 파일 이름으로 구분한다', async () => {
    const { compareWithKnown } = await import('./source-identity');
    const price: Source = { name: '가격표.txt', link: page, file: 'f1', body: '같은 글' };
    const other = body('같은 글', { name: '정책.txt', file: 'f2' });
    expect(compareWithKnown([price], other).state).toBe('new');
    // 이름이 같은 다른 첨부는 새 자료, 이름만 바뀐 같은 첨부는 같은 자료다.
    expect(compareWithKnown([price], { ...other, name: '가격표.txt' }).state).toBe('new');
    expect(compareWithKnown([price], { ...other, file: 'f1' }).state).toBe('same');
    const { file: _file, ...legacy } = price;
    expect(compareWithKnown([legacy], { ...other, name: '가격표.txt' }).state).toBe('same');
    expect(compareWithKnown([legacy], other).state).toBe('new');
    expect(compareWithKnown([legacy], body('같은 글')).state).toBe('new');
  });
});

describe('생성 입력', () => {
  const targets = [agreed('R1', '좌석을 고른다', ['S2:4']), agreed('R2', '최대 2매', ['S3:1'])];
  type Sent = ReturnType<typeof reviewRequest> & {
    evidence: { source: string; lines: string[] }[];
    omitted: string[];
  };
  const request = (m: Meeting, draft = emptyDraft) =>
    reviewRequest(m, draft, 'check', false) as unknown as Sent;

  it('시연 대상의 근거 줄과 표 머리글을 보내고 대상이 아닌 항목의 근거는 보내지 않는다', () => {
    const m = meeting([...targets, agreed('R3', '취소 수수료', ['S1:4'], { scope: '보류' })]);
    const { evidence } = request(m);
    const lines = evidence.flatMap((e) => e.lines);
    expect(lines).toEqual([
      'S2:2 좌석번호\t등급\t가격',
      'S2:4 C-315\tS\t66,000',
      'S3:1 합의: 1인당 예매를 최대 2매로 줄인다.',
    ]);
  });

  it('마크다운 표도 근거 줄과 머리글을 함께 보낸다', () => {
    const price: Source = {
      name: '가격.md',
      kind: '기타',
      round: 1,
      body: '| 좌석 | 가격 |\n|---|---|\n| A | 137,000 |\n| C | 66,000 |',
    };
    const m = meeting([agreed('R1', '좌석을 고른다', ['S2:4'])], [minutesDoc, price]);
    expect(request(m).evidence.flatMap((e) => e.lines)).toEqual([
      'S2:1 | 좌석 | 가격 |',
      'S2:4 | C | 66,000 |',
    ]);
  });

  it('양 끝 세로줄이 없는 정식 표와 탭 표의 머리글만 더하고 일반 문장은 섞지 않는다', () => {
    const lines = (body: string, line: number) =>
      request(
        meeting(
          [agreed('R1', '좌석을 고른다', ['S2:' + line])],
          [minutesDoc, { name: '가격.md', kind: '기타', round: 1, body }]
        )
      ).evidence.flatMap((e) => e.lines.map((x) => x.replace(/^S2:/, '')));
    expect(lines('좌석 | 가격\n---|---\nC | 66,000', 3)).toEqual(['1 좌석 | 가격', '3 C | 66,000']);
    expect(lines('| 좌석 | 가격\n:--- | ---:\nA | 1\nC | 66,000 |', 4)).toEqual([
      '1 | 좌석 | 가격',
      '4 C | 66,000 |',
    ]);
    // 표 바로 위 설명, 값이 없다는 뜻의 '-' 줄, 셀 안의 \\|를 머리글로 잘못 보지 않는다.
    expect(lines('A석 | B석 안내\n좌석 | 가격\n---|---\nA | 1\n- | -\nC | 66,000', 6)).toEqual([
      '2 좌석 | 가격',
      '6 C | 66,000',
    ]);
    expect(lines('좌석\\|구역 | 가격\n---|---\nC | 66,000', 3)[0]).toBe('1 좌석\\|구역 | 가격');
    // 구분 줄이 없거나 칸 수가 다르거나 빈 줄로 끊기면 표가 아니다.
    expect(lines('운영팀 | 개발팀 참석\n합의 | 좌석을 고른다', 2)).toEqual([
      '2 합의 | 좌석을 고른다',
    ]);
    expect(lines('참석자 | 운영 | 개발\n---|---\nC | 66,000', 3)).toEqual(['3 C | 66,000']);
    expect(lines('좌석 | 가격\n---|---\nC | 1\n\n합의 | 좌석 선택', 5)).toEqual([
      '5 합의 | 좌석 선택',
    ]);
    expect(lines('좌석 | 가격\n---|---\nC | 1\n좌석을 고른다', 4)).toEqual(['4 좌석을 고른다']);
    // 탭 표도 들여쓴 문장과 제목 줄을 머리글로 보지 않고, 첫 칸이 빈 줄은 표의 줄로 본다.
    expect(lines('\t가격은 다음과 같다\n좌석\t가격\nC\t66,000\n\t70,000', 4)).toEqual([
      '2 좌석\t가격',
      '4 70,000',
    ]);
    expect(lines('\t첫 문장이다\n\t좌석을 고른다', 2)).toEqual(['2 좌석을 고른다']);
  });

  it('채택으로 바뀌기 전 결정의 문장은 빼고, 이전 근거라도 표의 값은 남긴다', async () => {
    const { resolvePoint } = await import('./decision');
    const before = { ...four, refs: ['S1:3', 'S2:4'] };
    const pending = organize(meeting([before]), [{ ...two, refs: ['S3:1', 'S1:3', 'S2:4'] }]);
    const m = { ...pending, points: pending.points.map((p) => resolvePoint(p, 'adopt')) };
    const check = (value: Meeting) => {
      const lines = request(value).evidence.flatMap((e) => e.lines);
      expect(lines).toContain('S3:1 합의: 1인당 예매를 최대 2매로 줄인다.');
      expect(lines).toContain('S2:4 C-315\tS\t66,000');
      expect(lines.join()).not.toContain('최대 4매');
    };
    check(m);
    // 추적표에는 이전 근거도 남고, 다시 정리해도 옛 결정으로 기억한다.
    expect(m.points[0]!.refs).toContain('S1:3');
    check(organize(m, [row('R1', '1인당 예매는 최대 2매다', ['S3:1', 'S1:3', 'S2:4'])]));
  });

  it('제외하거나 확인하지 않은 내용은 회의 글과 이전 시연 기록으로도 보내지 않는다', () => {
    const old = meeting([agreed('R1', '좌석을 고른다', ['S2:4']), four]);
    old.points[1] = { ...four, id: 'R2' };
    old.points.push(agreed('R3', '비밀 정산 화면', ['S1:4']));
    const v = version(
      { ...old, tasks: '비밀 정산 담당', questions: '비밀 정산?' },
      '',
      'check',
      false
    );
    const m: Meeting = {
      ...meeting([...targets, agreed('R3', '비밀 정산 화면', ['S1:4'], { scope: '제외' })]),
      tasks: '비밀 정산 담당',
      questions: '비밀 정산?',
      teamNotes: [{ team: '정산팀', items: [{ text: '비밀 정산', refs: [] }] }],
      versions: [{ ...v, source: '<main>이전 화면</main>' }],
    };
    const sent = request(m);
    expect(JSON.stringify(sent)).not.toContain('비밀 정산');
    expect(JSON.stringify(sent)).not.toContain('최대 4매');
    expect(sent.base).toMatchObject({ version: 1, removed: ['R3'], changed: ['R2'] });
  });

  it('이미지가 한도를 넘으면 요청에 붙인 것을 먼저 보내고 빠진 이름을 알린다', () => {
    const image = 'data:image/png;base64,iVBORw0KGgo=';
    const pictures = Array.from(
      { length: 12 },
      (_, i): Source => ({
        name: '시안' + (i + 1),
        body: '',
        image,
      })
    );
    const m = meeting(targets, [minutesDoc, seats, second, ...pictures]);
    const all = request(m);
    expect(all.materials).toHaveLength(10);
    expect(all.omitted).toHaveLength(2);
    const extra = { name: '새 시안', kind: 'image' as const, image };
    const mixed = request(m, { ...emptyDraft, materials: [extra] });
    expect(mixed.materials[0]!.name).toBe('새 시안');
    expect(mixed.materials).toHaveLength(10);
    expect(mixed.omitted).toHaveLength(3);
  });

  it('근거가 한도를 넘으면 자르지 않고 줄 단위로 빼고 알린다', () => {
    const body = Array.from({ length: 30 }, (_, i) => i + 'x'.repeat(4000)).join('\n');
    const refs = Array.from({ length: 30 }, (_, i) => 'S1:' + (i + 1));
    const m = meeting([agreed('R1', '큰 자료', refs)], [{ name: '큰 회의록', body }]);
    const { evidence, omitted } = request(m);
    const lines = evidence.flatMap((e) => e.lines);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.length).toBeLessThan(30);
    expect(lines.every((l) => l.length > 4000)).toBe(true);
    expect(omitted.join()).toContain('큰 회의록');
    expect(omitted.join()).toContain(30 - lines.length + '줄');
  });
});

describe('조건을 통과한 버튼만 상태를 바꾼다', () => {
  // 시연 문서의 실행 코드를 격리된 문서에서 돌린다.
  function open() {
    const html = layoutHtml(
      {
        summary: '결제',
        css: '',
        html: '<section data-screen="pay"><input type="checkbox" id="agree"><button id="go" data-if="agree" data-else="fail" data-go="list" data-set="paid=yes">결제</button><button id="tolist" data-go="list">목록</button></section><section data-screen="fail"><button id="retry" data-go="pay">다시</button></section><section data-screen="list"><div id="done" data-show="paid=yes">결제 완료</div><button id="again" data-go="pay">새 결제</button></section>',
      },
      'none'
    );
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const code = doc.querySelector('script')!.textContent;
    new Function('document', 'scrollTo', 'dispatchEvent', code)(
      doc,
      () => {},
      () => true
    );
    const click = (id: string) => doc.getElementById(id)!.click();
    return { click, el: (id: string) => doc.getElementById(id) as HTMLInputElement };
  }
  it('동의하지 않은 결제 뒤 목록에는 완료가 없고, 동의하면 완료가 보인다', () => {
    const { click, el } = open();
    click('go');
    expect(el('retry').closest('section')!.hidden).toBe(false);
    click('retry');
    click('tolist');
    expect(el('done').hidden).toBe(true);
    click('again');
    el('agree').checked = true;
    click('go');
    expect(el('done').hidden).toBe(false);
  });
});
