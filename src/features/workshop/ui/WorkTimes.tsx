import type { JobView } from '../model/ai-job';
import { timeText, workTimes } from '../model/work-times';

/** 자료 읽기, 사람의 검토, AI 순서 대기와 실행에 걸린 시간을 나눠 보여 준다. */
export function WorkTimes({ job }: { job: Pick<JobView, 'kind' | 'log'> }) {
  const times = workTimes(job.kind, job.log);
  if (!times.length) return null;
  return (
    <p aria-label="걸린 시간">
      걸린 시간 ·{' '}
      {times
        .map(
          (t) => t.label + ' ' + timeText(t.ms) + (t.failed ? '(실패 ' + t.failed + '회 포함)' : '')
        )
        .join(' · ')}
    </p>
  );
}
