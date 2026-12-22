import type { Material, Meeting, Point, Source, Version } from './meeting';
import { evidenceLine, sourceLabel, splitRef } from './organize-minutes';
import { tableHeader } from './source-table';

/**
 * 시연을 만들 때 AI에 보내는 회의 근거와 시안 이미지. 첫 생성, 실패 뒤 이어 하기, 수정 요청이 모두 이 값을 쓴다.
 * 요약 문장만 보내면 표의 값이 사라지고, 원문 전체를 보내면 한도를 넘고 옛 결정이 섞인다.
 * 그래서 시연 대상의 근거 줄만 보내고, 한도를 넘어 뺀 것은 이름과 수를 돌려준다.
 */
export type Evidence = { source: string; lines: string[] };
const evidenceLimit = 40000;
// 서버의 요청 한도(18만 자)에서 지시문 몫을 뺀 크기.
const requestLimit = 165000;
const imageLimit = 10;
const imageBytes = 10000000;

export function evidenceOf(m: Pick<Meeting, 'sources'>, points: Point[], limit = evidenceLimit) {
  const picked = new Map<number, Set<number>>();
  const missed = new Map<number, number>();
  const split = new Map<number, string[]>();
  let size = 0;
  for (const point of points) {
    // 바뀌기 전 결정의 문장은 다시 등록한 회의록에 있어도 보내지 않는다. 그것뿐이면 근거를 비우지 않고 보낸다.
    const past = new Set(point.pastRefs?.map((ref) => evidenceLine(m.sources, ref)));
    const isPast = (ref: string) => past.has(evidenceLine(m.sources, ref));
    const hasCurrent = !!point.refs?.some((ref) => evidenceLine(m.sources, ref) && !isPast(ref));
    for (const ref of point.refs ?? []) {
      const at = evidenceLine(m.sources, ref) && splitRef(ref);
      if (!at) continue;
      const lines = split.get(at.source) ?? m.sources[at.source]!.body.split('\n');
      split.set(at.source, lines);
      const header = tableHeader(lines, at.line);
      // 표의 값은 결정이 아니라 자료이므로 이전 근거라도 남긴다.
      if (hasCurrent && isPast(ref) && header === undefined) continue;
      const chosen = picked.get(at.source) ?? new Set<number>();
      const wanted = [...new Set([header ?? at.line, at.line])].filter((n) => !chosen.has(n));
      const added = wanted.reduce((sum, n) => sum + JSON.stringify(lines[n]).length + 12, 0);
      if (!wanted.length) continue;
      if (size + added > limit) {
        missed.set(at.source, (missed.get(at.source) ?? 0) + 1);
        continue;
      }
      size += added;
      wanted.forEach((n) => chosen.add(n));
      picked.set(at.source, chosen);
    }
  }
  const label = (i: number) => sourceLabel(m.sources[i]!, i) + ' · ' + m.sources[i]!.name;
  const evidence = [...picked]
    .sort(([a], [b]) => a - b)
    .map(
      ([i, chosen]): Evidence => ({
        source: label(i),
        lines: [...chosen]
          .sort((a, b) => a - b)
          .map((n) => 'S' + (i + 1) + ':' + (n + 1) + ' ' + split.get(i)![n]!.trim()),
      })
    );
  const omitted = [...missed].map(([i, count]) => '근거 ' + count + '줄 · ' + label(i));
  return { evidence, omitted };
}

const imageOf = (s: Source): Material[] =>
  s.image ? [{ name: s.name, kind: 'image', image: s.image }] : [];

/** 요청에 붙인 자료를 먼저 넣고, 남은 자리에 아직 시연에 쓰지 않은 회의 시안을 최근 차수부터 넣는다. */
export function imagesFor(m: Meeting, attached: Material[], captures: string[]) {
  const previous = m.versions.at(-1);
  const fresh = m.sources
    .slice(previous?.sourceCount ?? 0)
    .toSorted((a, b) => (b.round ?? 1) - (a.round ?? 1))
    .flatMap(imageOf);
  const given = [...captures, ...attached.flatMap((x) => x.image ?? [])];
  let count = given.length;
  let bytes = given.reduce((sum, x) => sum + x.length, 0);
  const materials = [...attached];
  const omitted: string[] = [];
  for (const item of fresh) {
    if (count >= imageLimit || bytes + item.image!.length > imageBytes) {
      omitted.push('이미지 · ' + item.name);
      continue;
    }
    count++;
    bytes += item.image!.length;
    materials.push(item);
  }
  return { materials, omitted };
}

/** 이미지를 뺀 요청 글의 크기를 재고 남은 만큼만 근거에 쓴다. */
export function evidenceRoom(rest: unknown) {
  const text = JSON.stringify(rest, (_, value: unknown) =>
    typeof value === 'string' && value.startsWith('data:image/') ? '' : value
  );
  return Math.max(0, Math.min(evidenceLimit, requestLimit - text.length));
}

/** 화면 생성 방식의 기본값. 첫 생성과 이어 하기가 같은 방식으로 시작하고, 사용자가 고르면 그 선택을 쓴다. */
export function prefersLayout(m: Meeting) {
  const previous: Version | undefined = m.versions.at(-1);
  if (previous) return !!previous.layout;
  return m.points.length > 5 || m.points.some((p) => p.scope !== undefined);
}
