import type { EarlierStep, JobLog, JobView } from './ai-job';

export type WorkTime = { label: string; ms: number; failed?: number };
const total = (log: { ms: number }[]) => log.reduce((sum, l) => sum + l.ms, 0);
/** 함께 돌린 묶음은 겹친 시간을 한 번만 센다. at은 끝난 시각이다. */
function elapsed(log: { ms: number; at?: string }[]) {
  let until = -Infinity;
  return log
    .map(({ ms, at }) => ({ ms, end: Date.parse(at ?? '') }))
    .sort((a, b) => a.end - a.ms - (b.end - b.ms))
    .reduce((sum, { ms, end }) => {
      if (Number.isNaN(end)) return sum + ms;
      const added = Math.max(0, end - Math.max(until, end - ms));
      until = Math.max(until, end);
      return sum + added;
    }, 0);
}

/** 기다린 시간을 무엇 때문이었는지로 나눈다. 재지 않은 것은 0초로 적지 않고 뺀다. */
export function workTimes(kind: JobView['kind'], log: JobLog[]): WorkTime[] {
  const of = (...steps: string[]) => log.filter((l) => steps.includes(l.step) && !l.reused);
  const analysis = of('part', 'merge');
  const ai = (label: string, own: JobLog[]) => ({
    label,
    own,
    failed: own.filter((l) => l.code !== 'ok').length,
  });
  const groups = [
    { label: '자료 읽기', own: of('read'), failed: 0 },
    ai('초안 AI', kind === 'draft' ? analysis : of('sketch')),
    { label: '초안 검토', own: of('review'), failed: 0 },
    {
      label: 'AI 순서 대기',
      own: log.filter((l) => l.queuedMs).map((l) => ({ ms: l.queuedMs! })),
      failed: 0,
    },
    ai('상세 분석 AI', kind === 'draft' ? [] : analysis),
    ai('시연 AI', of('demo')),
    { label: '저장', own: of('store', 'storeDemo'), failed: 0 },
  ];
  return groups
    .filter((g) => g.own.length > 0)
    .map(({ label, own, failed }) => ({ label, ms: elapsed(own), ...(failed && { failed }) }));
}
/** 초안 작업이 이미 적은 시간. 이어지는 작업에 함께 보여 주되 서버 기록에는 다시 적지 않게 표시한다. */
export function stepsOfDraft(log: JobLog[]): EarlierStep[] {
  const read = log.filter((l) => l.step === 'read');
  const ai = log.filter((l) => l.step === 'part' || l.step === 'merge');
  return [
    ...(read.length ? [{ step: 'read' as const, ms: total(read), logged: true }] : []),
    ...(ai.length
      ? [
          {
            step: 'sketch' as const,
            ms: elapsed(ai),
            queuedMs: ai.reduce((sum, l) => sum + (l.queuedMs ?? 0), 0),
            logged: true,
          },
        ]
      : []),
  ];
}
export const timeText = (ms: number) => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return Math.floor(seconds / 60) + '분 ' + (seconds % 60) + '초';
};
