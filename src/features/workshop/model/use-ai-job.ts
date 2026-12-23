import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  acknowledgeJob,
  cancelJob,
  jobResult,
  rebaseJob,
  retryJob,
  startJob,
  viewJob,
} from '../api/jobs';
import { canRetry, isActive, type JobRequest, type JobView } from './ai-job';
import type { Meeting } from './meeting';
import { upgradeMeeting } from './requirements';
import { meetings, useStoreMeeting } from './use-workshop';

/** 접수 번호와 owner는 이 훅이 넣는다. 회의 작업의 owner는 보낸 회의의 번호다. */
export type NewJob = JobRequest extends infer R
  ? R extends JobRequest
    ? Omit<R, 'id' | 'owner'>
    : never
  : never;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const content = (m: Meeting) => JSON.stringify({ ...upgradeMeeting(m), stamp: 0 });

/**
 * DB가 없으면 서버가 만든 결과를 이 화면이 받아 브라우저에 저장한다. 저장한 뒤에 받았다고 알리므로
 * 그 사이 창이 닫혀도 다시 받는다. 회의가 그동안 바뀌었으면 덮지 않고 서버가 새 내용에 다시 얹게 한다.
 */
async function receive(job: JobView, store: (m: Meeting) => Promise<Meeting>) {
  if (job.saves === 'server' || !job.unsaved) return job;
  return navigator.locks.request('studio-job-' + job.id, async () => {
    const latest = await viewJob(job.owner);
    if (latest?.id !== job.id || !latest.unsaved) return latest;
    const { meeting, revision } = await jobResult(job);
    const current = (await meetings()).find((m) => m.id === job.owner);
    const moved = current && current.stamp !== meeting.stamp;
    if (moved && content(current) !== content(meeting))
      return isActive(latest) ? latest : rebaseJob(job, current);
    if (!moved) await store(meeting);
    return acknowledgeJob(job, revision);
  });
}

/**
 * 회의(또는 등록 초안) 한 건의 AI 작업. 등록, 상세 분석, 자료 덧붙이기, 시연 만들기가 함께 쓴다.
 * owner가 비어 있으면 아직 맡긴 작업이 없는 것이다. 작업은 서버가 하므로 화면을 떠나거나 새로고침해도 이어지고, 다시 열면 같은 작업을 보여 준다.
 */
export function useAiJob(owner: string) {
  const client = useQueryClient();
  const storeMeeting = useStoreMeeting();
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);
  const about = (owner: string) => ({
    queryKey: ['ai-job', owner],
    queryFn: async () => {
      const view = await viewJob(owner);
      const job = view && (await receive(view, storeMeeting));
      // 서버가 DB에 저장했으면 보고 있는 회의를 새로 읽는다.
      const seen = client.getQueryData<Meeting | null>(['workshop', owner]);
      if (job?.saves === 'server' && seen && seen.stamp < job.stamp) {
        await client.invalidateQueries({ queryKey: ['workshop', owner] });
        await client.invalidateQueries({ queryKey: ['workshop-list'] });
      }
      return job;
    },
  });
  const query = useQuery({
    ...about(owner),
    enabled: !!owner,
    retry: false,
    refetchInterval: ({ state }) =>
      state.error ? 3000 : isActive(state.data) || state.data?.unsaved ? 700 : false,
  });
  const show = (job: JobView) => client.setQueryData(['ai-job', job.owner], job);
  /** 끝나거나 멈추고 결과까지 저장될 때를 기다린다. 화면을 떠났으면 undefined를 주며, 작업은 서버가 계속한다. */
  async function finish(target = owner): Promise<JobView | undefined> {
    let failures = 0;
    for (;;) {
      if (left.current) return undefined;
      try {
        const job = await client.query({ ...about(target), staleTime: 0, retry: false });
        failures = 0;
        if (!job) throw Error('작업을 찾을 수 없습니다. 서버가 다시 시작되었을 수 있습니다.');
        if (!isActive(job) && !job.unsaved) return left.current ? undefined : job;
      } catch (e) {
        // 한두 번 끊긴 것은 작업의 실패가 아니다.
        if (++failures > 4) throw e;
      }
      await wait(400);
    }
  }
  return {
    job: query.data ?? undefined,
    /** 진행을 묻거나 결과를 저장하지 못한 이유. 작업 자체의 실패는 job.problem에 있다. */
    unreachable: query.error?.message,
    finish,
    async run(request: NewJob) {
      const target = request.kind === 'meeting' ? request.meeting.id : owner;
      show(await startJob({ ...request, id: crypto.randomUUID(), owner: target } as JobRequest));
      return finish(target);
    },
    /** 멈춘 단계부터 잇는다. 끝난 단계와 묶음은 다시 묻지 않는다. */
    async retry(meeting?: Meeting) {
      if (!query.data) return undefined;
      show(await retryJob(query.data, meeting));
      return finish();
    },
    async cancel() {
      if (query.data) show(await cancelJob(query.data));
    },
    /** 이어 할 생각이 없는 멈춘 작업과 그 중간 결과를 지운다. */
    async discard() {
      if (query.data && canRetry(query.data)) show(await cancelJob(query.data));
    },
  };
}
export type AiJob = ReturnType<typeof useAiJob>;
/** 작업이 멈춘 이유. 취소했거나 끝났으면 빈 문자열이다. */
export const failureOf = (job: JobView) => (canRetry(job) ? (job.problem?.message ?? '') : '');
