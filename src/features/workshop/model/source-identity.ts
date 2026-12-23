import { sourceKinds, type Material, type Source, type SourceKind } from './meeting';

/**
 * 링크로 읽은 자료가 이미 등록한 자료인지 가린다. 주소만 같다고 건너뛰면 바뀐 내용을 잃고,
 * 주소만 다르게 보면 같은 폴더를 다시 읽을 때 모두 중복된다. 그래서 페이지·첨부 ID와 내용을 함께 본다.
 */
type Linked = Pick<Source, 'name' | 'link' | 'file' | 'contentKey' | 'image'> & { body?: string };

/** 같은 노션 페이지는 주소 표기가 달라도 같은 값이 된다. 그 밖의 링크는 주소 그대로 쓴다. */
export function pageKey(link: string) {
  const url = new URL(link);
  return /(^|\.)notion\.(so|com)$/.test(url.hostname)
    ? (url.searchParams.get('p') ?? url.pathname).replaceAll('-', '').slice(-32).toLowerCase()
    : link;
}

/** 내용 비교용 지문(53비트). 보안 용도가 아니며 같은 자료의 이전 내용과만 비교한다. */
export function contentKey(text: string) {
  let a = 0xdeadbeef,
    b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return text.length + ':' + (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
const content = (x: Linked) => x.image ?? x.body ?? '';
const keyOf = (x: Linked) => x.contentKey ?? contentKey(content(x));
// 첨부 ID를 저장하지 않던 이전 자료는 파일 이름으로 첨부인지 본다.
const looksLikeFile = (name: string) =>
  /\.(txt|md|pdf|docx|xlsx|html?|png|jpe?g|webp)$/i.test(name);

function sameOrigin(known: Linked, item: Linked) {
  if (!known.link || !item.link || !content(known).trim()) return false;
  if (pageKey(known.link) !== pageKey(item.link)) return false;
  if (known.file) return known.file === item.file;
  return item.file ? known.name === item.name : !looksLikeFile(known.name);
}

/** 가장 최근에 등록한 같은 자료와 비교한다. */
export function compareWithKnown(
  known: (Source | Material)[],
  item: Material
): { state: 'new' | 'same' | 'changed'; kind?: SourceKind } {
  const last = known.findLast((x) => sameOrigin(x, item));
  if (!last) return { state: 'new' };
  if (keyOf(last) === keyOf(item)) return { state: 'same' };
  // 등록한 자료(Source)의 kind만 자료 종류다. 붙이는 중인 자료(Material)의 kind는 문서·이미지 구분이다.
  const kind = 'sourceKind' in last ? last.sourceKind : sourceKinds.find((k) => k === last.kind);
  return { state: 'changed', kind };
}
