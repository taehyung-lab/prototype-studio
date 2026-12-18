import { layoutHtml } from './layout-html';
import type { Meeting, Point, Version } from './meeting';

// 요구사항은 회의 안에서 다시 쓰지 않는 키(R1, R2…)로 화면 요소와 연결한다.
// 순번으로 연결하면 요구사항을 지우거나 추가했을 때 이전 화면 요소가 다른 요구사항을 가리킨다.
const pointKey = /^R(\d+)$/;
export const checkStates = ['반영됨', '빠짐', '다르게 됨'] as const;
export type CheckState = (typeof checkStates)[number];

function lastKey(points: Point[]) {
  return Math.max(0, ...points.map((p) => Number(pointKey.exec(p.id)?.[1] ?? 0)));
}
/** used에는 현재 요구사항과 모든 버전의 요구사항을 넣는다. 지운 키도 다시 쓰지 않기 위해서다. */
export function keyedPoints(texts: string[], used: Point[]): Point[] {
  const last = lastKey(used);
  return texts.map((text, i) => ({ id: 'R' + (last + i + 1), text }));
}
export function usedPoints(m: Pick<Meeting, 'points' | 'versions'>) {
  return [...m.points, ...m.versions.flatMap((v) => v.notes.points)];
}
/** 수정 중인 요구사항 목록 끝에 빈 항목을 더한다. 작성 중인 항목과 저장된 모든 버전의 키를 피한다. */
export function addPoint(m: Pick<Meeting, 'points' | 'versions'>, editing: Point[]) {
  return [...editing, ...keyedPoints([''], [...editing, ...usedPoints(m)])];
}

/** 요구사항 id가 UUID이고 화면 요소가 순번을 저장하던 이전 회의를 고정 키 형식으로 읽는다. */
export function upgradeMeeting(m: Meeting): Meeting {
  const all = usedPoints(m);
  const legacy = (v: Version) =>
    v.design?.screens.some((s) => s.items.some((i) => typeof i.point === 'number')) ||
    /data-point="\d+"/.test(v.layout?.html ?? '');
  if (all.every((p) => pointKey.test(p.id)) && !m.versions.some(legacy)) return m;
  let last = lastKey(all);
  const keys = new Map<string, string>();
  const keyOf = (id: string) => {
    if (pointKey.test(id)) return id;
    if (!keys.has(id)) keys.set(id, 'R' + ++last);
    return keys.get(id)!;
  };
  const rekey = (points: Point[]) => points.map((p) => ({ ...p, id: keyOf(p.id) }));
  const versions = m.versions.map((v) => {
    const points = rekey(v.notes.points);
    const byOrder = (n: number) => points[n - 1]?.id ?? '';
    const next: Version = { ...v, notes: { ...v.notes, points } };
    if (v.design)
      next.design = {
        ...v.design,
        screens: v.design.screens.map((s) => ({
          ...s,
          items: s.items.map((item) => ({
            ...item,
            point: typeof item.point === 'number' ? byOrder(item.point) : item.point,
          })),
        })),
      };
    if (v.layout && legacy(v)) {
      next.layout = {
        ...v.layout,
        html: v.layout.html.replace(/ data-point="(\d+)"/g, (_, n: string) => {
          const id = byOrder(Number(n));
          return id ? ' data-point="' + id + '"' : '';
        }),
      };
      // 저장해 둔 HTML은 이전 순번을 담고 있으므로 변환한 구성에서 다시 만든다.
      delete next.source;
    }
    return next;
  });
  return { ...m, points: rekey(m.points), versions };
}

/** 요구사항 키별로 이 버전에서 연결된 화면 영역 이름(data-area와 같은 값)을 돌려준다. */
export function requirementLinks(v: Version): Map<string, string[]> {
  const links = new Map<string, string[]>();
  const add = (key: string, area: string) => {
    if (!key) return;
    links.set(key, [...(links.get(key) ?? []), area]);
  };
  if (v.design) {
    for (const item of v.design.screens.flatMap((s) => s.items))
      add(String(item.point), item.id + ' · ' + item.label);
  } else if (v.layout) {
    const doc = new DOMParser().parseFromString(layoutHtml(v.layout, false), 'text/html');
    for (const el of doc.querySelectorAll<HTMLElement>('[data-point]'))
      add(el.dataset.point!, el.dataset.area!);
  } else if (v.kind === 'check') {
    // 점검표 예시는 요구사항마다 한 줄을 그리므로 그 줄이 연결 대상이다.
    v.notes.points.forEach((p, i) => add(p.id, '요구사항 ' + (i + 1)));
  }
  // 환불·가입 예시는 고정된 화면이라 어떤 요구사항을 구현했는지 알 수 없다. 연결을 짐작하지 않고
  // 모든 요구사항을 '연결된 화면 없음'으로 두어 개발자가 확인표에서 직접 판단하게 한다.
  return links;
}

/** AI가 돌려준 화면이 현재 요구사항 목록에 없는 키를 쓰면 그 키를 돌려준다. */
export function unknownKeys(v: Version, points: Point[]) {
  return [...requirementLinks(v).keys()].filter((key) => !points.some((p) => p.id === key));
}

/** 최신 버전 확인표에서 반영되지 않은 현재 요구사항. 수정사항 반영에서 골라 요청에 넣는다. */
export function openChecks(m: Meeting) {
  const checks = m.versions.at(-1)?.checks ?? {};
  return m.points
    .filter((p) => checks[p.id] && checks[p.id] !== '반영됨')
    .map((p) => ({ id: p.id, text: p.text, state: checks[p.id]! }));
}
