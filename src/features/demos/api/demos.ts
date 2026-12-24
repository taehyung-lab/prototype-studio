import type { ChangeRequest, DemoSummary, DemoView } from '../model/demo';
import type { DemoMaterial } from '../model/materials';

async function post<T>(command: object): Promise<T> {
  const response = await fetch('/__studio/demos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, msw/passthrough' },
    body: JSON.stringify(command),
  }).catch(() => undefined);
  const data: unknown = await response?.json().catch(() => undefined);
  if (response?.ok) return data as T;
  throw Error(
    (data as { message?: string } | undefined)?.message ??
      '로컬 서버에 연결할 수 없습니다. 개발 서버가 켜져 있는지 확인하세요.'
  );
}
export const listDemos = () => post<DemoSummary[]>({ op: 'list' });
export const viewDemo = (id: string) => post<DemoView>({ op: 'view', id });
/** 내려받을 시연 파일의 내용. */
export async function readDemoHtml(address: string) {
  const response = await fetch(address, { headers: { Accept: 'text/html, msw/passthrough' } });
  if (!response.ok) throw Error('시연 파일을 받지 못했습니다. 개발 서버를 확인하고 다시 받으세요.');
  return response.text();
}
/** JPEG 하나를 저장하고 이름을 받는다. closeups는 나눠 크게 본 그림, sharp는 시연의 화면으로 쓸 선명한 그림의 이름이다. */
export const savePicture = (jpeg: string, beside: { closeups?: string[]; sharp?: string } = {}) =>
  post<{ name: string }>({ op: 'picture', jpeg, ...beside });
export const createDemo = (title: string, materials: DemoMaterial[]) =>
  post<DemoSummary>({ op: 'create', title, materials });
export const changeDemo = (id: string, change: ChangeRequest) =>
  post<DemoSummary>({ op: 'change', id, ...change });
/** 멈춘 작업을 잇는다. answer는 되물은 것의 답이다. */
export const retryDemo = (id: string, answer?: string) =>
  post<DemoSummary>({ op: 'retry', id, answer });
/** 번호가 가리키는 자료의 글. */
export const readOriginals = (id: string, refs: string[]) =>
  post<{ ref: string; from: string; text: string }[]>({ op: 'originals', id, refs });
export const cancelDemo = (id: string) => post<DemoSummary>({ op: 'cancel', id });
/** 새 자료의 다른 내용 대신 기존 합의를 유지한다. */
export const keepNote = (id: string, proposal: string) =>
  post<DemoSummary>({ op: 'keep', id, proposal });
