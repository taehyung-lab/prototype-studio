import { problemMessage, type JobKey, type JobRequest, type JobView } from '../model/ai-job';
import type { Meeting } from '../model/meeting';

/** AI 작업의 접수·조회·취소. 요청은 바로 끝나고 작업은 서버가 계속한다. */
async function post<T>(data: { op: string } & Record<string, unknown>): Promise<T> {
  const response = await fetch('/__studio/jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, msw/passthrough' },
    body: JSON.stringify(data),
  });
  if (response.ok) return response.json() as Promise<T>;
  const { code = '' } = (await response.json().catch(() => ({}))) as { code?: string };
  throw Error(
    response.status === 409 || response.status === 413
      ? problemMessage(code)
      : '로컬 서버에 연결할 수 없습니다. 서버와 PostgreSQL 실행 상태를 확인하세요.'
  );
}
export const startJob = (request: JobRequest) => post<JobView>({ op: 'start', request });
export const viewJob = (owner: string) => post<JobView | null>({ op: 'view', owner });
export const cancelJob = (key: JobKey) => post<JobView>({ op: 'cancel', ...key });
export const retryJob = (key: JobKey, meeting?: Meeting) =>
  post<JobView>({ op: 'retry', ...key, meeting });
export const jobResult = (key: JobKey) =>
  post<{ meeting: Meeting; revision: number }>({ op: 'result', ...key });
export const acknowledgeJob = (key: JobKey, revision: number) =>
  post<JobView>({ op: 'acknowledge', ...key, revision });
export const rebaseJob = (key: JobKey, meeting: Meeting) =>
  post<JobView>({ op: 'rebase', ...key, meeting });
