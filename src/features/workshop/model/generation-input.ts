import {
  analysisState,
  type Material,
  type Meeting,
  type Point,
  type Source,
  type Version,
} from './meeting';
import { evidenceLine, sourceLabel, splitRef } from './organize-minutes';
import { inDemo } from './requirements';
import { imageBytes, imageLimit, requestLimit, sentSize } from './request-limits';
import { findRows, lookupAreas, mentionedColumns, sheetsOf } from './source-areas';
import { tableCells, tableHeaders } from './source-table';

/**
 * 시연을 만들 때 AI에 보내는 회의 근거와 시안 이미지. 첫 생성, 실패 뒤 이어 하기, 수정 요청이 모두 이 값을 쓴다.
 * 요약 문장만 보내면 표의 값이 사라지고, 원문 전체를 보내면 한도를 넘고 옛 결정이 섞인다.
 * 그래서 시연 대상의 근거 줄만 보내고, 한도를 넘어 뺀 것은 이름과 수를 돌려준다.
 */
export type Evidence = { source: string; lines: string[] };
const evidenceLimit = 40000;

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
      const sheet = sheetsOf(m.sources[at.source]!).findLast((s) => s.line <= at.line);
      const headers = tableHeaders(lines, at.line, sheet?.line);
      // 표의 값은 결정이 아니라 자료이므로 이전 근거라도 남긴다.
      if (hasCurrent && isPast(ref) && !headers.length) continue;
      const chosen = picked.get(at.source) ?? new Set<number>();
      const wanted = [...new Set([...headers, at.line])].filter((n) => !chosen.has(n));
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

const referenceLimit = 12000;
/**
 * 값만 찾기로 고른 표에서 시연 대상에 이름이 나온 행을 머리글과 함께 찾는다. 결정의 근거가 아니라 값의 참고다.
 * 열 이름은 나오는데 행을 못 찾았거나 한도로 못 넣은 항목은 unverified로 돌려주어 값을 지어내지 않게 한다.
 */
export function referencesOf(m: Pick<Meeting, 'sources'>, points: Point[], room = referenceLimit) {
  const references: Evidence[] = [];
  /** 값을 찾은 항목과 열. 같은 열이 다른 표에도 있을 수 있어 표를 모두 본 뒤에 뺀다. */
  const found = new Set<string>();
  const wanted = new Map<string, Set<string>>();
  const texts = points.map((p) => ({
    id: p.id,
    text: [p.text, ...(p.refs ?? []).map((ref) => evidenceLine(m.sources, ref) ?? '')].join('\n'),
  }));
  let left = Math.min(room, referenceLimit);
  m.sources.forEach((source, i) => {
    const areas = lookupAreas(source);
    if (!areas.length) return;
    const lines = source.body.split('\n');
    const chosen = new Set<number>();
    for (const area of areas)
      for (const { id, text } of texts) {
        const columns = mentionedColumns(area, lines, text);
        for (const row of findRows(area, text)) {
          const added = [row.header, row.line].filter((n) => !chosen.has(n));
          const size = added.reduce((sum, n) => sum + sentSize(lines[n]!) + 14, 0);
          if (size > left) break;
          left -= size;
          added.forEach((n) => chosen.add(n));
          tableCells(lines[row.header]).forEach((name, at) => {
            if (row.cells[at]) found.add(id + ' ' + name);
          });
        }
        if (columns.length) wanted.set(id, new Set([...(wanted.get(id) ?? []), ...columns]));
      }
    if (chosen.size)
      references.push({
        source: sourceLabel(source, i) + ' · ' + source.name,
        lines: [...chosen]
          .sort((a, b) => a - b)
          .map((n) => 'S' + (i + 1) + ':' + (n + 1) + ' ' + lines[n]!.trim()),
      });
  });
  const unverified = [...wanted]
    .map(([point, columns]) => ({
      point,
      columns: [...columns].filter((name) => !found.has(point + ' ' + name)),
    }))
    .filter((x) => x.columns.length);
  return { references, unverified };
}

/** 시연 대상 중 원문 줄이 실제로 연결된 수. 상세 분석을 마쳤는지와 따로 센다. */
export function evidenceCoverage({ points, sources }: Pick<Meeting, 'points' | 'sources'>) {
  const targets = points.filter(inDemo);
  const linked = targets.filter((p) => p.refs?.some((ref) => evidenceLine(sources, ref)));
  return { targets: targets.length, linked: linked.length };
}
export const coverageText = ({ targets, linked }: ReturnType<typeof evidenceCoverage>) =>
  '시연 대상 ' + targets + '개 중 원문 연결 ' + linked + '개';
/** 회의 조회와 등록 창에 보여 주는 분석 상태. complete면 더 할 일이 없어 안내를 숨긴다. */
export function analysisSummary(m: Meeting) {
  const state = analysisState(m);
  const coverage = evidenceCoverage(m);
  const readable = m.sources.some((s) => s.body.trim() || s.image);
  const added = m.analysis ? Math.max(0, m.sources.length - m.analysis.sourceCount) : 0;
  const names = {
    pending: '상세 분석을 마치지 않음',
    failed: ['상세 분석 중단', m.analysis?.stopped].filter(Boolean).join(' · '),
    done: '상세 분석 완료',
    unknown: '상세 분석 완료 여부 확인 불가',
    none: 'AI 상세 분석을 하지 않은 회의',
  };
  const unread = (state === 'done' && m.analysis?.unread) || [];
  return {
    unread,
    complete:
      !readable ||
      (state === 'done' && !added && !unread.length && coverage.linked === coverage.targets),
    text: [
      names[state] + (unread.length ? ' · 일부 범위만 읽음' : ''),
      added && '분석하지 않은 자료 ' + added + '개',
      coverageText(coverage),
    ]
      .filter(Boolean)
      .join(' · '),
    reason: state === 'failed' ? m.analysis?.reason : undefined,
    action:
      state === 'failed' || state === 'pending' || (state === 'done' && added)
        ? '상세 분석 이어서 하기'
        : state === 'done'
          ? '상세 분석 다시 하기'
          : '상세 분석 실행',
  };
}
/** 근거를 확인하지 못한 시연에 붙이는 표시. 앱, 오프라인 HTML, 진행 자료가 같은 글을 쓴다. 표시할 것이 없으면 빈 문자열. */
export function evidenceWarning(m: Meeting, v: Version) {
  // 기록이 없던 이전 버전은 회의가 AI 정리본인지로만 가린다.
  const analysis = v.analysis ?? (m.ai ? 'unknown' : 'none');
  const coverage = evidenceCoverage({ points: v.notes.points, sources: m.sources });
  if (analysis === 'none') return '';
  const unfinished = analysis === 'pending' || analysis === 'failed';
  const unread = v.unread?.length ?? 0;
  const linked = !unfinished && coverage.linked === coverage.targets;
  if (linked && !unread) return '';
  const reason = unfinished
    ? '상세 분석을 마치지 않은 초안으로 만든 시연'
    : analysis === 'unknown'
      ? '상세 분석 완료 여부 확인 불가'
      : '상세 분석에서 근거를 찾지 못한 항목 있음';
  return [
    ...(linked ? [] : ['근거 미검증', reason]),
    ...(unread
      ? ['일부 범위만 분석', '확인하지 않은 범위 ' + unread + '건에 다른 결정이 있을 수 있음']
      : []),
    coverageText(coverage),
  ].join(' · ');
}
/** 회의 정리를 문서로 내려받거나 인쇄할 때 적는 말. 전체를 읽었으면 빈 문자열이다. */
export function partialNotice(m: Meeting) {
  const unread = analysisSummary(m).unread;
  return unread.length
    ? '일부 범위만 분석 · 다음 범위에 다른 결정이 있을 수 있음 · ' + unread.join(' / ')
    : '';
}
/** 이 시연을 만들 때 분석하지 않았거나, 한도로 보내지 못했거나, 값을 찾지 못한 것. 전달 자료에 이름을 적는다. */
export const uncheckedScope = (v: Version) => [
  ...new Set([...(v.omitted ?? []), ...(v.unread ?? []).map(unreadText)]),
];
export const unreadText = (scope: string) => '분석하지 않은 범위 · ' + scope;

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
