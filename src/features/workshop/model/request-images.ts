import { imageLimit } from './request-limits';

/**
 * AI 요청에 담긴 이미지를 첨부 파일로 꺼낸다. 로컬 AI 서버(server/studio-ai.ts)가 Codex에 `-i`로 넘긴다.
 * 순서: 선택한 의견의 캡처 → 화면 표시(①②…)의 캡처 → 붙인 자료 이미지. 꺼낸 자리에는 '첨부 n'을 남겨
 * AI가 본문에서 몇 번째 이미지인지 알 수 있게 한다. 원래 요청은 바꾸지 않는다.
 */
const dataUrl = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/;
// PNG와 JPEG 파일의 첫 바이트(base64). 형식과 내용이 다르면 거절한다.
const signature = { png: 'iVBORw0KGgo', jpeg: '/9j/' };

export type AttachedImage = { type: 'png' | 'jpeg'; base64: string };

export function takeImages<T extends Record<string, unknown>>(input: T) {
  const images: AttachedImage[] = [];
  function take(value: unknown) {
    const match = typeof value === 'string' ? dataUrl.exec(value) : null;
    const type = match?.[1] as AttachedImage['type'] | undefined;
    if (!match || !type || !match[2]!.startsWith(signature[type]) || images.length >= imageLimit)
      throw Error('image');
    images.push({ type, base64: match[2]! });
    return '첨부 ' + images.length;
  }
  const rows = (key: string) =>
    Array.isArray(input[key]) ? (input[key] as Record<string, unknown>[]) : undefined;
  const withCapture = (list = [] as Record<string, unknown>[]) =>
    list.map((row) => {
      const capture = row?.capture as Record<string, unknown> | undefined;
      return capture?.png === undefined
        ? row
        : { ...row, capture: { ...capture, png: take(capture.png) } };
    });
  const sent: Record<string, unknown> = { ...input };
  if (rows('feedback')) sent.feedback = withCapture(rows('feedback'));
  if (rows('marks')) sent.marks = withCapture(rows('marks'));
  if (rows('materials'))
    sent.materials = rows('materials')!.map((row) =>
      row?.image === undefined ? row : { ...row, image: take(row.image) }
    );
  return { images, input: images.length ? (sent as T) : input };
}
