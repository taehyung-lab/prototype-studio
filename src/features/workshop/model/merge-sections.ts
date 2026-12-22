import { needsEvidence } from './agreement';
import type { MinutesResult } from './ai-schema';
import { words } from './changed-sources';
import type { Point } from './meeting';
import { sameText } from './organize-minutes';

/**
 * 묶음마다 찾은 항목과 합친 결과를 하나씩 대조한다. 합친 항목은 from에 묶음 항목의 번호를 적어 돌려주고,
 * 앱은 그 말을 그대로 믿지 않고 문구, 숫자, 부정 표현, 개발 처리, 충돌이 남았는지 본다.
 * 같은 줄에 결정이 여럿일 수 있으므로 근거 줄이 같다는 것만으로 합쳐졌다고 보지 않는다.
 * 문자열로만 보므로 뜻이 같은지는 사람이 정한다. 빠졌거나 어긋나면 막고, 문구가 줄기만 했으면 알리기만 한다.
 */
type Item = MinutesResult['points'][number];
const keyOf = (section: number, item: number) => section + 1 + '-' + (item + 1);
/** AI에 보내는 묶음 결과. 항목마다 번호(key)를 붙인다. */
export const keyedSections = (sections: MinutesResult[]) =>
  sections.map((s, i) => ({
    ...s,
    points: s.points.map(({ from: _from, ...p }, j) => ({ key: keyOf(i, j), ...p })),
  }));

/** 5,000과 5000은 같은 숫자로 본다. */
const numbers = (text: string) =>
  new Set(text.replace(/(\d),(?=\d{3}(?!\d))/g, '$1').match(/\d+/g) ?? []);
const denies = (text: string) => /금지|불가|않|없|못|제외|말고/.test(text);
/** text의 낱말 가운데 whole에 남은 비율. '선택'과 '선택한다'는 같은 낱말로 본다. */
function kept(text: string, whole: string) {
  const own = [...words(text)];
  const others = [...words(whole)];
  const found = own.filter((w) => others.some((o) => o.startsWith(w) || w.startsWith(o)));
  return own.length ? found.length / own.length : 1;
}
/** 번호를 적지 않았을 때는 문구가 양쪽 모두 남은 경우만 같은 항목으로 본다. */
const sameMeaning = (a: string, b: string) =>
  sameText(a, b) ||
  (words(a).size > 0 &&
    kept(a, b) === 1 &&
    kept(b, a) === 1 &&
    denies(a) === denies(b) &&
    [...numbers(a)].sort().join() === [...numbers(b)].sort().join());
/** 합친 항목이 묶음 항목과 어긋나는 점. */
function mismatch(item: Item, whole: Item) {
  return [
    kept(item.text, whole.text) === 0 && '남은 낱말이 없음',
    [...numbers(item.text)].some((n) => !numbers(whole.text).has(n)) && '숫자가 다름',
    denies(item.text) !== denies(whole.text) && '허용과 금지가 다름',
    item.scope &&
      whole.scope &&
      item.scope !== whole.scope &&
      '개발 처리가 ' + item.scope + '에서 ' + whole.scope + '으로 바뀜',
    needsEvidence(item.status) && !needsEvidence(whole.status) && '묶음에서는 ' + item.status,
  ].filter((x) => typeof x === 'string');
}
/** 요구사항 번호가 서로 다르면 문구가 같거나 AI가 합쳤다고 해도 다른 항목이다. */
const differentIds = (a: Item, b: Item) => !!a.id && !!b.id && a.id !== b.id;
const claims = (whole: Item, key: string) => !!whole.from?.includes(key);
/**
 * 묶음 항목이 들어간 합친 항목. 번호가 다른 항목을 먼저 빼고
 * 같은 요구사항 번호, AI가 적은 연결, 같은 근거 줄의 같은 문구, 같은 문구 순으로 찾는다.
 */
function wholeOf(item: Item, key: string, points: Item[]) {
  const open = points.filter((p) => !differentIds(p, item));
  const own = open.filter((p) => item.id && p.id === item.id);
  if (own.length) return own.find((p) => claims(p, key)) ?? own[0];
  const claimed = open.find((p) => claims(p, key) && kept(item.text, p.text) > 0);
  if (claimed) return claimed;
  const same = open.filter((p) => sameMeaning(p.text, item.text));
  return same.find((p) => p.refs.some((ref) => item.refs.includes(ref))) ?? same[0];
}
/**
 * AI가 요구사항 번호를 빼고 합친 항목에 번호를 돌려준다. 여러 번호를 합쳤으면 문구가 가장 가까운 하나만 준다.
 * 나머지 번호의 항목은 wholeOf가 찾지 못해 따로 되살아난다.
 */
function restoreIds(points: Item[], sections: MinutesResult[]) {
  const numbered = sections.flatMap((s, i) =>
    s.points.flatMap((item, j) => (item.id ? [{ item, key: keyOf(i, j) }] : []))
  );
  for (const whole of points.filter((p) => !p.id)) {
    const near = (item: Item) => kept(item.text, whole.text) + kept(whole.text, item.text);
    const [closest] = numbered
      .filter(({ item }) => needsEvidence(item.status) || item.conflict?.trim())
      .filter(({ item }) => !points.some((p) => p.id === item.id))
      .filter(({ item, key }) =>
        claims(whole, key) ? kept(item.text, whole.text) > 0 : sameMeaning(item.text, whole.text)
      )
      .sort((a, b) => near(b.item) - near(a.item));
    if (closest) whole.id = closest.item.id;
  }
}
/** 합쳤다고 했지만 번호가 달라 나눈 항목의 근거는 합친 항목에서 뺀다. 자기 묶음 항목도 댄 줄은 남긴다. */
function dropOthersRefs(points: Item[], sections: MinutesResult[]) {
  const items = sections.flatMap((s, i) => s.points.map((item, j) => ({ item, key: keyOf(i, j) })));
  for (const whole of points) {
    const refsOf = (other: boolean) =>
      items
        .filter(({ item, key }) =>
          other
            ? claims(whole, key) && differentIds(whole, item)
            : wholeOf(item, key, points) === whole
        )
        .flatMap(({ item }) => item.refs);
    const others = new Set(refsOf(true));
    if (!others.size) continue;
    const own = new Set(refsOf(false));
    whole.refs = whole.refs.filter((ref) => own.has(ref) || !others.has(ref));
  }
}
const add = (before: string | undefined, more: string) =>
  [before?.trim(), more].filter(Boolean).join(' · ');

/** existing은 이미 저장한 결정이다. 합치기가 묶음에 없던 이전 결정을 그대로 돌려준 것은 새 숫자로 보지 않는다. */
export function checkMerged(
  result: MinutesResult,
  sections: MinutesResult[],
  existing: Pick<Point, 'id' | 'text'>[] = []
): MinutesResult {
  const points = result.points.map((p) => ({ ...p }));
  const answered = [...points];
  restoreIds(points, sections);
  dropOthersRefs(points, sections);
  /** 합친 항목에 실제로 들어간 묶음 항목의 문구. */
  const parts = new Map<Item, string[]>();
  sections.forEach((section, i) =>
    section.points.forEach((item, j) => {
      if (!needsEvidence(item.status) && !item.conflict?.trim()) return;
      const whole = wholeOf(item, keyOf(i, j), points);
      if (!whole) {
        points.push({
          ...item,
          from: [keyOf(i, j)],
          conflict: add(item.conflict, '묶음에서 찾은 내용이 합친 결과에서 빠짐'),
        });
        return;
      }
      parts.set(whole, [...(parts.get(whole) ?? []), item.text]);
      whole.refs = [...new Set([...whole.refs, ...item.refs])];
      const conflict = item.conflict?.trim();
      if (conflict && kept(conflict, whole.conflict ?? '') < 1)
        whole.conflict = add(whole.conflict, conflict);
      // 이미 충돌을 적었으면 사용자가 확인할 항목이다.
      if (whole.conflict?.trim()) return;
      const wrong = mismatch(item, whole);
      if (wrong.length)
        whole.conflict = '합친 묶음 내용과 다름 · ' + item.text + ' (' + wrong.join(', ') + ')';
      else if (kept(item.text, whole.text) <= 2 / 3)
        whole.note = add(whole.note, '합치며 줄어든 문구 · ' + item.text);
    })
  );
  for (const whole of answered) {
    if (!needsEvidence(whole.status)) continue;
    const texts = parts.get(whole) ?? existing.filter((p) => p.id === whole.id).map((p) => p.text);
    const known = new Set(texts.flatMap((text) => [...numbers(text)]));
    const added = [...numbers(whole.text)].filter((n) => !known.has(n));
    if (added.length)
      whole.conflict = add(
        whole.conflict,
        '묶음에 없던 숫자 ' + added.join(', ') + '이(가) 더해짐'
      );
  }
  return { ...result, points };
}
