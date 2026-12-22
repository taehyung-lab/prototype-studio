import { needsEvidence } from './agreement';
import type { MinutesResult } from './ai-schema';
import { words } from './changed-sources';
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

const numbers = (text: string) => new Set(text.match(/\d+/g) ?? []);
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
    [...numbers(item.text)].some((n) => !numbers(whole.text).has(n)) && '숫자가 다름',
    denies(item.text) !== denies(whole.text) && '허용과 금지가 다름',
    item.scope &&
      whole.scope &&
      item.scope !== whole.scope &&
      '개발 처리가 ' + item.scope + '에서 ' + whole.scope + '으로 바뀜',
    needsEvidence(item.status) && !needsEvidence(whole.status) && '묶음에서는 ' + item.status,
  ].filter((x) => typeof x === 'string');
}
/**
 * 묶음 항목이 들어간 합친 항목. AI가 적은 번호, 요구사항 번호, 같은 근거 줄의 같은 문구, 같은 문구 순으로 찾는다.
 * 요구사항 번호가 서로 다르면 문구가 같아도 다른 항목이다. 충돌 표시가 옆 항목으로 번지지 않게 한다.
 */
function wholeOf(item: Item, key: string, points: Item[]) {
  const claimed = points.find((p) => p.from?.includes(key));
  if (claimed && kept(item.text, claimed.text) > 0) return claimed;
  const own = item.id && points.find((p) => p.id === item.id);
  if (own) return own;
  const same = points.filter((p) => !(p.id && item.id) && sameMeaning(p.text, item.text));
  return same.find((p) => p.refs.some((ref) => item.refs.includes(ref))) ?? same[0];
}
const add = (before: string | undefined, more: string) =>
  [before?.trim(), more].filter(Boolean).join(' · ');

export function checkMerged(result: MinutesResult, sections: MinutesResult[]): MinutesResult {
  const points = result.points.map((p) => ({ ...p }));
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
  return { ...result, points };
}
