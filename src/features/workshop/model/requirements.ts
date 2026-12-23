import { layoutHtml } from './layout-html';
import type { Meeting, Point, Version } from './meeting';
import { workLinks } from './work-rules';
import { shownByDefault, type AgreementState } from './agreement';

/** 합의 상태. 직접 쓴 요구사항은 상태가 없으며 합의로 본다. */
export const statusOf = (p: Pick<Point, 'status'>): AgreementState => p.status ?? '합의';
/** 확인이 끝났다면 시연에 들어갈 내용인지: 합의·방향만 합의이거나 개발자가 직접 넣은 것. */
export const forDemo = (p: Pick<Point, 'status' | 'scope' | 'included'>) =>
  p.scope !== '제외' &&
  p.scope !== '보류' &&
  (p.included === true || (p.scope !== '결정 필요' && shownByDefault(statusOf(p))));
/** 시연과 확인표, 수정 요청에 들어가는 요구사항. 재확인이 남은 항목은 개발자가 전에 정했더라도 뺀다. */
export const inDemo = (p: Point) => !p.review && forDemo(p);

// 요구사항은 회의 안에서 다시 쓰지 않는 키(R1, R2…)로 화면 요소와 연결한다.
// 순번으로 연결하면 요구사항을 지우거나 추가했을 때 이전 화면 요소가 다른 요구사항을 가리킨다.
const pointKey = /^R(\d+)$/;
export const checkStates = ['반영됨', '빠짐', '다르게 됨'] as const;
export type CheckState = (typeof checkStates)[number];
/** note는 무엇이 빠졌거나 어떻게 달라야 하는지다. 수정 요청에 그대로 들어간다. '다르게 됨'은 반드시 적는다. */
export type Check = { state: CheckState; note?: string };
export const needsNote = (state: CheckState) => state === '다르게 됨';

function lastKey(points: Point[]) {
  return Math.max(0, ...points.map((p) => Number(pointKey.exec(p.id)?.[1] ?? 0)));
}
/** used에는 현재 요구사항과 모든 버전의 요구사항을 넣는다. 지운 키도 다시 쓰지 않기 위해서다. */
export function keyedPoints(texts: string[], used: Point[]): Point[] {
  const last = lastKey(used);
  return texts.map((text, i) => ({ id: 'R' + (last + i + 1), text }));
}
type Keyed = Pick<Meeting, 'points' | 'versions' | 'removed'>;
export function usedPoints(m: Keyed): Point[] {
  return [...m.points, ...(m.removed ?? []), ...m.versions.flatMap((v) => v.notes.points)];
}
/** 수정 중인 요구사항 목록 끝에 빈 항목을 더한다. 작성 중인 항목과 저장된 모든 버전의 키를 피한다. */
export function addPoint(m: Keyed, editing: Point[]) {
  return [...editing, ...keyedPoints([''], [...editing, ...usedPoints(m)])];
}

/** 요구사항 id가 UUID이고 화면 요소가 순번을 저장하던 이전 회의를 고정 키 형식으로 읽는다. */
export function upgradeMeeting(m: Meeting): Meeting {
  const all = usedPoints(m);
  const legacy = (v: Version) =>
    v.design?.screens.some((s) => s.items.some((i) => typeof i.point === 'number')) ||
    /data-point="\d+"/.test(v.layout?.html ?? '') ||
    Object.values(v.checks ?? {}).some((c) => typeof c === 'string');
  // 이전 형식은 합의서 근거가 없는 요구사항을 candidate로 표시했다. 지금은 합의 상태로 읽는다.
  const candidate = (p: Point) => 'candidate' in p;
  if (all.every((p) => pointKey.test(p.id) && !candidate(p)) && !m.versions.some(legacy)) return m;
  let last = lastKey(all);
  const keys = new Map<string, string>();
  const keyOf = (id: string) => {
    if (pointKey.test(id)) return id;
    if (!keys.has(id)) keys.set(id, 'R' + ++last);
    return keys.get(id)!;
  };
  const rekey = (points: Point[]) =>
    points.map((p) => {
      const { candidate: wasCandidate, ...rest } = p as Point & { candidate?: boolean };
      return {
        ...rest,
        id: keyOf(p.id),
        ...(wasCandidate !== undefined &&
          !p.status && { status: wasCandidate ? '미확정' : '합의' }),
      } as Point;
    });
  const versions = m.versions.map((v) => {
    const points = rekey(v.notes.points);
    const byOrder = (n: number) => points[n - 1]?.id ?? '';
    const next: Version = { ...v, notes: { ...v.notes, points } };
    // 상태만 저장하던 확인 기록은 메모 없는 기록으로 읽는다.
    if (v.checks)
      next.checks = Object.fromEntries(
        Object.entries(v.checks).map(([key, c]) => [
          key,
          typeof c === 'string' ? { state: c as CheckState } : c,
        ])
      );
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
    if (v.layout && /data-point="\d+"/.test(v.layout.html)) {
      next.layout = {
        ...v.layout,
        // 속성 앞 구분 문자는 공백·줄바꿈·탭 무엇이든 그대로 둔다.
        html: v.layout.html.replace(/(\s)data-point="(\d+)"/g, (_, gap: string, n: string) => {
          const id = byOrder(Number(n));
          return id ? gap + 'data-point="' + id + '"' : '';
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
    const doc = new DOMParser().parseFromString(layoutHtml(v.layout, 'none'), 'text/html');
    for (const el of doc.querySelectorAll<HTMLElement>('[data-point]'))
      add(el.dataset.point!, el.dataset.area!);
    for (const { point, area } of workLinks(v.layout))
      if (!links.get(point)?.includes(area)) add(point, area);
  } else if (v.kind === 'check') {
    // 점검표 예시는 요구사항마다 한 줄을 그리므로 그 줄이 연결 대상이다.
    v.notes.points.filter(inDemo).forEach((p, i) => add(p.id, '요구사항 ' + (i + 1)));
  }
  // 환불·가입 예시는 고정된 화면이라 어떤 요구사항을 구현했는지 알 수 없다. 연결을 짐작하지 않고
  // 모든 요구사항을 '연결된 화면 없음'으로 두어 개발자가 확인표에서 직접 판단하게 한다.
  return links;
}

/** AI가 돌려준 화면이 현재 요구사항 목록에 없는 키를 쓰면 그 키를 돌려준다. */
export function unknownKeys(v: Version, points: Point[]) {
  const used = [
    ...requirementLinks(v).keys(),
    ...(v.layout?.unsupported ?? []).map((u) => u.point),
  ];
  return [...new Set(used)].filter((key) => !points.some((p) => p.id === key));
}

/** 최신 버전 확인표에서 반영되지 않은 현재 요구사항. 수정사항 반영에서 골라 요청에 넣는다. */
export function openChecks(m: Meeting) {
  const checks = m.versions.at(-1)?.checks ?? {};
  return m.points.flatMap((p) => {
    const check = checks[p.id];
    if (!check || check.state === '반영됨' || !inDemo(p)) return [];
    return [{ id: p.id, text: p.text, state: check.state, note: check.note ?? '' }];
  });
}
