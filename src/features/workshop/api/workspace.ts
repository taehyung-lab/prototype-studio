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
/** child는 폴더에서 찾은 하위 문서다. 시작 폴더만 시연 구획에서 멈추고, 멈춘 제목을 excluded로 받는다. pictures는 읽지 않은 그림 수다. */
export const importNotion = (url: string, round = 1, child = false) =>
  post<{ body: string; links?: Related[]; excluded?: string[]; pictures?: number }>('notion', {
    url,
    round,
    child,
  });
export const importAttachment = (url: string, file: string) =>
  post<{ bytes: string }>('notion', { url, file });
/** 로그인된 브라우저로 피그마 링크를 열어 보이는 화면을 PNG data URL로 받는다. */
export const importFigma = (url: string) => post<{ image: string }>('figma', { url });
