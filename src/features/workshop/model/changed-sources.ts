import type { Meeting, Source } from './meeting';
import { evidenceOf, type Evidence } from './generation-input';
import { evidenceLine, sourceLabel } from './organize-minutes';
import { requestLimit, sentSize } from './request-limits';
import { looksDecided, sheetsOf } from './source-areas';
import { tableHeaders } from './source-table';

/**
 * 다음 회의 자료를 덧붙일 때 바뀐 자료만 새로 읽는 방법. 이전 결정은 요약이 아니라 원문 근거 줄로 다시 보내고,
 * 새 자료와 같은 낱말이 나오는 이전 원문도 찾아 함께 보낸다. 낱말이 겹치지 않는 이전 내용과의 충돌은 찾지 못하므로
 * 사용자가 고를 때만 쓰고, 조건을 하나라도 못 갖추면 전체 자료를 다시 분석한다.
 */
const evidenceRoom = 60000;
const relatedRoom = 30000;

/** 바뀐 자료만 읽을 수 없는 이유. 읽을 수 있으면 빈 문자열이다. */
export function reuseProblem(m: Meeting, added: Source[]) {
  if (m.analysis?.state !== 'done' || m.analysis.sourceCount !== m.sources.length)
    return '이전 자료의 상세 분석을 모두 마치지 않았습니다.';
  if (m.analysis.reused) return '지난번에도 바뀐 자료만 읽었으므로 이번에는 전체를 확인합니다.';
  if (added.some((s) => s.kind === '개발 기획'))
    return '개발 기획은 이전 요구사항 전체와 대조해야 합니다.';
  if (m.points.some((p) => p.review)) return '확인하지 않은 변경 제안이 남아 있습니다.';
  if (m.points.some((p) => !p.refs?.some((ref) => evidenceLine(m.sources, ref))))
    return '원문 근거가 없는 요구사항이 있습니다.';
  if (evidenceOf(m, m.points, evidenceRoom).omitted.length)
    return '이전 근거가 많아 한 번에 다시 읽을 수 없습니다.';
  return '';
}

/** 조사를 뗀 낱말. 뜻이 같은 다른 낱말은 찾지 못한다. */
export const words = (line: string) =>
  new Set(
    (line.match(/[가-힣]{2,}|[A-Za-z][A-Za-z0-9]+/g) ?? []).map((w) =>
      w.length > 2
        ? w.replace(/(?:에서|으로|까지|부터|은|는|이|가|을|를|에|의|로|도|과|와|만)$/, '')
        : w
    )
  );
/** 이전 자료에서 새 자료와 같은 낱말이 나오는 줄을 드문 낱말부터 고른다. */
function relatedLines(sources: Source[], from: number, sentRefs: Set<string>) {
  const fresh = new Set<string>();
  for (const s of sources.slice(from))
    for (const line of s.body.split('\n')) for (const w of words(line)) fresh.add(w);
  const seen = new Map<string, number>();
  const rows = sources.slice(0, from).flatMap((s, i) =>
    s.body.split('\n').flatMap((line, n) => {
      const shared = [...words(line)].filter((w) => fresh.has(w));
      shared.forEach((w) => seen.set(w, (seen.get(w) ?? 0) + 1));
      return shared.length ? [{ i, n, shared }] : [];
    })
  );
  const scored = rows
    .map((row) => ({ ...row, score: row.shared.reduce((sum, w) => sum + 1 / seen.get(w)!, 0) }))
    .sort((a, b) => b.score - a.score);
  const chosen = new Map<number, Set<number>>();
  let room = relatedRoom;
  let left = 0;
  for (const { i, n } of scored) {
    if (sentRefs.has('S' + (i + 1) + ':' + (n + 1))) continue;
    const lines = sources[i]!.body.split('\n');
    const picked = chosen.get(i) ?? new Set<number>();
    const sheet = sheetsOf(sources[i]!).findLast((s) => s.line <= n)?.line;
    const wanted = [...tableHeaders(lines, n, sheet), n].filter((x) => !picked.has(x));
    const size = wanted.reduce((sum, x) => sum + sentSize(lines[x]!) + 14, 0);
    if (size > room) {
      left++;
      continue;
    }
    room -= size;
    wanted.forEach((x) => picked.add(x));
    chosen.set(i, picked);
  }
  const related = [...chosen]
    .sort(([a], [b]) => a - b)
    .map(([i, picked]): Evidence => {
      const lines = sources[i]!.body.split('\n');
      return {
        source: sourceLabel(sources[i]!, i) + ' · ' + sources[i]!.name,
        lines: [...picked]
          .sort((a, b) => a - b)
          .map((n) => 'S' + (i + 1) + ':' + (n + 1) + ' ' + lines[n]!.trim()),
      };
    });
  return { related, left };
}
/** 이전 결정의 원문 근거와, 새 자료와 겹치는 이전 원문. from은 새 자료의 첫 순서다. */
export function previousContext(m: Meeting, from: number) {
  const { evidence } = evidenceOf(m, m.points, evidenceRoom);
  const sent = new Set(evidence.flatMap((e) => e.lines.map((line) => line.split(' ')[0]!)));
  return { evidence, ...relatedLines(m.sources, from, sent) };
}
/** 이전 근거까지 넣고도 새 자료를 나눠 보낼 자리가 있는지. */
export const roomFor = (context: unknown) => requestLimit - JSON.stringify(context).length;

/** 새 자료의 결정·변경 문장 가운데 어느 항목의 근거로도 쓰이지 않은 줄. */
export function uncitedLines(sources: Source[], from: number, refs: string[]) {
  const cited = new Set(refs);
  return sources.slice(from).flatMap((s, k) =>
    s.body.split('\n').flatMap((line, n) => {
      const ref = 'S' + (from + k + 1) + ':' + (n + 1);
      return looksDecided(line) && !cited.has(ref) ? [ref + ' ' + line.trim()] : [];
    })
  );
}
