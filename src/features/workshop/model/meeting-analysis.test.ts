import { describe, expect, it } from 'vitest';
import { applyDraft, draftItems } from './draft-edits';
import { evidenceCoverage, evidenceWarning } from './generation-input';
import { analysisState, makeMeeting, status, version, type Meeting } from './meeting';
import { organizeMinutes } from './organize-minutes';
import { preparePresentation } from './presentation';
import { inDemo, usedPoints } from './requirements';
import { trackingHtml } from './tracking-html';

// 가상 회의. 초안에서 사용자가 정한 것과 상세 분석이 찾은 것을 섞지 않는지 본다.
const body = '예매 조회\n예매 등록\n정산 내역\n환불 접수';
const agenda = {
  title: '가상 예매',
  summary: 'AI 요약',
  items: ['예매 조회', '예매 등록', '정산 내역'].map((text) => ({ text, status: '합의' as const })),
};
const base = () => makeMeeting('가상', '2026-01-01', [{ name: '회의', body }]);
const plan = { state: '' as const, note: '', refs: [] };
const found = (id: string, text: string, line: number, extra = {}) => ({
  id,
  text,
  refs: ['S1:' + line],
  status: '합의' as const,
  owner: '',
  plan,
  ...extra,
});
const minutes = (points: ReturnType<typeof found>[]) => ({
  title: '가상 예매',
  summary: '상세 요약',
  tasks: '',
  questions: '',
  teams: [],
  points,
});
const organized = (m: Meeting, points: ReturnType<typeof found>[]): Meeting => ({
  ...m,
  ...organizeMinutes(m, minutes(points), true),
});

describe('초안에서 고친 내용 보호', () => {
  it('고친 문구는 남기고 상세 분석 문구는 제안으로 보여 준다', () => {
    const draft = draftItems(agenda);
    draft.items[0]!.text = '예매번호로 조회';
    const m = organized(applyDraft(base(), agenda, draft), [
      found('R1', '예매 조회', 1),
      found('R2', '예매 등록 화면', 2),
      found('R3', '정산 내역', 3),
    ]);
    expect(m.points[0]).toMatchObject({ text: '예매번호로 조회', refs: ['S1:1'], status: '합의' });
    expect(m.points[0]!.question).toContain('예매 조회');
    // 고치지 않은 문구는 전처럼 상세 분석이 다듬는다.
    expect(m.points[1]!.text).toBe('예매 등록 화면');
  });
  it('뺀 안건은 다시 발견돼도 시연에 돌아오지 않고, 뺀 이유를 확인하게 한다', () => {
    const draft = draftItems(agenda);
    draft.removed = draft.items.splice(2, 1);
    const m = applyDraft(base(), agenda, draft);
    expect(m.points.map((p) => p.id)).toEqual(['R1', 'R2']);
    expect(usedPoints(m).map((p) => p.id)).toContain('R3');
    for (const id of ['R3', '']) {
      const next = organized(m, [
        found('R1', '예매 조회', 1),
        found('R2', '예매 등록', 2),
        found(id, '정산 내역', 3),
      ]);
      const back = next.points.find((p) => p.text === '정산 내역')!;
      expect(back.id).toBe('R3');
      expect(inDemo(back)).toBe(false);
      expect(back.review).toBeUndefined();
      expect(back.question).toContain('초안에서 뺀 안건');
      // 같은 자료로 다시 정리해도 시연으로 돌아오지 않는다.
      const again = organized(next, [
        found('R1', '예매 조회', 1),
        found('R2', '예매 등록', 2),
        found('R3', '정산 내역', 3, { scope: '반영' }),
      ]);
      expect(again.points.filter(inDemo).map((p) => p.id)).toEqual(['R1', 'R2']);
    }
  });
  it('바꾼 순서를 지키고 새로 찾은 결정은 뒤에 더한다', () => {
    const draft = draftItems(agenda);
    draft.items.reverse();
    const m = organized(applyDraft(base(), agenda, draft), [
      found('', '환불 접수', 4),
      found('R3', '예매 조회', 1),
      found('R2', '예매 등록', 2),
      found('R1', '정산 내역', 3),
    ]);
    expect(m.points.map((p) => p.text)).toEqual([
      '정산 내역',
      '예매 등록',
      '예매 조회',
      '환불 접수',
    ]);
  });
  it('고친 요약은 남기고 고치지 않은 요약은 상세 분석 것을 쓴다', () => {
    const draft = draftItems(agenda);
    const points = [1, 2, 3].map((n) => found('R' + n, agenda.items[n - 1]!.text, n));
    expect(organized(applyDraft(base(), agenda, draft), points).summary).toBe('상세 요약');
    draft.summary = '내가 쓴 요약';
    const m = organized(applyDraft(base(), agenda, draft), points);
    expect(m.summary).toBe('내가 쓴 요약');
    expect(m.summaryProposal).toBe('상세 요약');
  });
  it('추가한 안건에 원문 근거가 없으면 문구는 남기되 합의로 두지 않는다', () => {
    const draft = draftItems(agenda);
    draft.items.push({ key: 'new', text: '알림 발송', status: '합의' });
    const m = organized(
      applyDraft(base(), agenda, draft),
      [1, 2, 3].map((n) => found('R' + n, agenda.items[n - 1]!.text, n))
    );
    expect(m.points.find((p) => p.text === '알림 발송')).toMatchObject({ status: '미확정' });
  });
});

describe('상세 분석 기록과 근거 범위', () => {
  const linked = (): Meeting => ({
    ...base(),
    ai: true,
    points: [
      { id: 'R1', text: '예매 조회', refs: ['S1:1'] },
      { id: 'R2', text: '예매 등록', refs: [] },
      { id: 'R3', text: '정산 내역', refs: ['S1:3'], status: '미확정' },
    ],
  });
  const record = (state: 'done' | 'failed') => ({ state, at: '', sourceCount: 1 });
  it('분석 완료와 근거 연결을 따로 센다', () => {
    const m = linked();
    expect(evidenceCoverage(m)).toEqual({ targets: 2, linked: 1 });
    expect(analysisState({ ...m, analysis: record('done') })).toBe('done');
    expect(analysisState({ ...m, analysis: record('failed') })).toBe('failed');
    // 기록이 없던 이전 AI 회의는 근거가 있어도 완료로 추정하지 않는다.
    expect(analysisState(m)).toBe('unknown');
    expect(analysisState({ ...m, ai: undefined })).toBe('none');
  });
  it('목록은 실패한 정리를 정리 완료로 보여 주지 않는다', () => {
    const m = linked();
    expect(status({ ...m, analysis: record('failed') })).toBe('분석 미완료');
    expect(status({ ...m, analysis: record('done') })).toBe('정리 완료');
    expect(status(m)).toBe('분석 확인 불가');
    expect(status({ ...m, ai: undefined })).toBe('정리 완료');
  });
  it('초안으로 만든 시연은 이후 분석이 끝나도 앱·오프라인 HTML·진행 자료에 미검증으로 남는다', () => {
    const draft = { ...linked(), analysis: record('failed') };
    const v = version(draft, '', 'check', false);
    const m = { ...draft, analysis: record('done'), versions: [v] };
    expect(evidenceWarning(m, v)).toContain('시연 대상 2개 중 원문 연결 1개');
    expect(trackingHtml(m, 1)).toContain('근거 미검증');
    expect(preparePresentation(m, 1).files['시연진행자료.md']).toContain('근거 미검증');
    const points = m.points.map((p) => ({ ...p, refs: ['S1:1'] }));
    const checked = version({ ...m, points }, '', 'check', false);
    expect(evidenceWarning({ ...m, versions: [checked] }, checked)).toBe('');
  });
});
