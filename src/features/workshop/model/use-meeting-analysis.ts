import { useState } from 'react';
import { canRetry, isActive, type ReadMode } from './ai-job';
import type { Meeting } from './meeting';
import { useAiJob } from './use-ai-job';

/** 회의 화면이 보여 주는 AI 작업. 멈춘 작업이 있으면 그 단계부터, 없으면 저장된 자료로 상세 분석을 새로 한다. */
export function useMeetingJob(id: string) {
  const { job, unreachable, run, retry, cancel, discard } = useAiJob(id);
  const [failed, fail] = useState('');
  const guard = async (action: () => Promise<unknown>) => {
    fail('');
    try {
      await action();
    } catch (e) {
      fail(e instanceof Error ? e.message : '다시 시도하세요.');
    }
  };
  const stuck = canRetry(job) ? job : undefined;
  return {
    active: isActive(job) ? job : undefined,
    stuck,
    /** 마지막으로 끝난 작업. 걸린 시간을 보여 준다. */
    ended: job?.state === 'done' ? job : undefined,
    failed: failed || unreachable || stuck?.problem?.message || '',
    resume: (m: Meeting) => guard(() => (stuck ? retry(m) : analyze(m))),
    analyze: (m: Meeting) => guard(() => analyze(m)),
    /** 값만 찾기로 고른 표와 근거만 다시 읽은 이전 자료까지 모두 읽는다. */
    analyzeAll: (m: Meeting) => guard(() => analyze(m, 'all')),
    cancel: () => void guard(cancel),
    discard: () => void guard(discard),
  };
  function analyze(meeting: Meeting, read?: ReadMode) {
    return run({ kind: 'meeting', meeting, steps: ['analysis'], read });
  }
}
export type MeetingJob = ReturnType<typeof useMeetingJob>;
