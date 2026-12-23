import { expect, it } from 'vitest';
import type { JobLog } from './ai-job';
import { workTimes } from './work-times';

const log = (step: string, ms: number, rest: Partial<JobLog> = {}): JobLog => ({
  step,
  ms,
  at: '',
  code: 'ok',
  ...rest,
});
it('자료 읽기, 사람의 검토, 순서 대기, AI 실행을 섞지 않고 실패한 시도도 센다', () => {
  const times = workTimes('meeting', [
    log('read', 12000),
    log('sketch', 20000, { queuedMs: 1000 }),
    log('review', 65000),
    log('part', 30000, { queuedMs: 4000 }),
    log('part', 9000, { code: 'provider' }),
    log('part', 0, { reused: true }),
    log('merge', 10000),
    log('store', 40),
    log('demo', 50000, { queuedMs: 500 }),
    log('storeDemo', 60),
  ]);
  expect(times).toEqual([
    { label: '자료 읽기', ms: 12000 },
    { label: '초안 AI', ms: 20000 },
    { label: '초안 검토', ms: 65000 },
    { label: 'AI 순서 대기', ms: 5500 },
    { label: '상세 분석 AI', ms: 49000, failed: 1 },
    { label: '시연 AI', ms: 50000 },
    { label: '저장', ms: 100 },
  ]);
});
it('함께 돌린 묶음은 겹친 시간을 한 번만 센다', () => {
  const at = (seconds: number) => ({ at: new Date(seconds * 1000).toISOString() });
  const times = workTimes('meeting', [
    log('part', 60000, at(100)), // 40~100초
    log('part', 90000, at(130)), // 40~130초
    log('part', 20000, at(120)), // 100~120초
    log('merge', 30000, at(200)), // 170~200초
  ]);
  expect(times).toEqual([{ label: '상세 분석 AI', ms: 120000 }]);
});
it('초안 작업의 AI 시간은 상세 분석으로 적지 않고, 재지 않은 단계는 0초로 꾸미지 않는다', () => {
  expect(workTimes('draft', [log('read', 3000), log('part', 5000), log('merge', 1000)])).toEqual([
    { label: '자료 읽기', ms: 3000 },
    { label: '초안 AI', ms: 6000 },
  ]);
  expect(workTimes('meeting', [log('demo', 5000)])).toEqual([{ label: '시연 AI', ms: 5000 }]);
});
