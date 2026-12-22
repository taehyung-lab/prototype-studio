import type { Meeting } from '../model/meeting';
async function post<T>(path: string, data: unknown): Promise<T> {
  const response = await fetch('/__studio/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, msw/passthrough' },
    body: JSON.stringify(data),
  });
  if (!response.ok)
    throw Error(
      response.status === 409
        ? '다른 창에서 변경했습니다. 새로고침 후 다시 시도하세요.'
        : response.status === 413
          ? '자료가 너무 큽니다. 첨부 자료를 줄여주세요.'
          : '로컬 서버에 연결할 수 없습니다. PostgreSQL 실행 상태를 확인하세요.'
    );
  return response.json();
}
export const storedMeetings = () => post<Meeting[] | null>('meetings', { op: 'list' });
export const writeMeeting = (meeting: Meeting, op = 'save') =>
  post<{ saved: boolean } | null>('meetings', { op, meeting });
export type Related = { name: string; link?: string; file?: string };
export const importNotion = (url: string, round = 1) =>
  post<{ body: string; links?: Related[] }>('notion', { url, round });
export const importAttachment = (url: string, file: string) =>
  post<{ bytes: string }>('notion', { url, file });
/** 로그인된 브라우저로 피그마 링크를 열어 보이는 화면을 PNG data URL로 받는다. */
export const importFigma = (url: string) => post<{ image: string }>('figma', { url });
