import type { z } from 'zod';
import type { minutes } from './ai-schema';
import type { Meeting, Point, Source, Team, TeamNote } from './meeting';
import { keyedPoints, usedPoints } from './requirements';

// AI는 근거 문장을 다시 쓰지 않고 'S2:14'(2번 자료 14번째 줄)처럼 줄 번호만 돌려준다.
// 앱이 그 줄이 실제로 있는지 확인하고 원문 줄을 그대로 보여 준다.
export const unknownTeam = '팀 확인 필요';
const refPattern = /^S(\d+):(\d+)$/;

export function sourceLabel(s: Source, index: number) {
  return ['S' + (index + 1), s.kind ?? '기타', (s.round ?? 1) + '차'].join(' · ');
}
export function numberedSources(sources: Source[]) {
  return sources
    .map((s, i) => {
      if (!s.body.trim()) return '';
      const lines = s.body
        .split('\n')
        .map((line, n) => (line.trim() ? 'S' + (i + 1) + ':' + (n + 1) + ' ' + line.trim() : ''))
        .filter(Boolean);
      return [sourceLabel(s, i) + ' · ' + s.name, ...lines].join('\n');
    })
    .filter(Boolean)
    .join('\n\n');
}
function sourceOf(sources: Source[], ref: string) {
  const match = refPattern.exec(ref);
  if (!match) return undefined;
  const source = sources[Number(match[1]) - 1];
  const line = source?.body.split('\n')[Number(match[2]) - 1]?.trim();
  return source && line ? { source, line } : undefined;
}
/** 근거 줄의 원문. 없는 자료나 빈 줄을 가리키면 undefined. */
export function evidenceLine(sources: Source[], ref: string) {
  return sourceOf(sources, ref)?.line;
}
const validRefs = (sources: Source[], refs: string[]) =>
  refs.filter((ref) => sourceOf(sources, ref));

export function parseTeams(text: string): Team[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name = '', people = ''] = line.split(/[:：]/);
      return {
        name: name.trim(),
        people: people
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean),
      };
    })
    .filter((t) => t.name);
}

type Minutes = z.infer<typeof minutes>;
/**
 * AI 정리 결과를 회의 정리로 바꾼다.
 * keep: 이미 저장한 회의를 다시 정리하면 기존 요구사항 키를 유지한다. 등록 중이면 false.
 */
export function organizeMinutes(m: Meeting, result: Minutes, keep: boolean) {
  const agreed = m.sources.some((s) => s.kind === '합의서' && s.body.trim());
  const existing = keep ? m.points : [];
  const used: Point[] = keep ? usedPoints(m) : m.versions.flatMap((v) => v.notes.points);
  const kept = new Set<string>();
  const drafted = result.points.map((p) => {
    const id = existing.some((e) => e.id === p.id) && !kept.has(p.id) ? p.id : '';
    if (id) kept.add(id);
    return { ...p, id };
  });
  const fresh = keyedPoints(
    drafted.filter((p) => !p.id).map((p) => p.text),
    [...used, ...existing]
  );
  const points = drafted.map((p): Point => {
    const refs = validRefs(m.sources, p.refs);
    const id = p.id || fresh.shift()!.id;
    // 개발자가 시연에 넣기로 한 선택은 같은 키로 남은 요구사항에 그대로 둔다.
    const included = keep && m.points.some((x) => x.id === id && x.included);
    return {
      id,
      text: p.text,
      refs,
      // 합의서가 있으면 합의서 줄을 근거로 둔 요구사항만 합의로 본다. 판정은 AI가 아니라 앱이 한다.
      candidate: agreed && !refs.some((ref) => sourceOf(m.sources, ref)?.source.kind === '합의서'),
      ...(included && { included }),
    };
  });

  const registered = (m.teams ?? []).map((t) => t.name);
  const columns = new Map<string, TeamNote['items']>(registered.map((name) => [name, []]));
  for (const { team, items } of result.teams) {
    const known = !registered.length || registered.includes(team) || team === unknownTeam;
    const name = known ? team : unknownTeam;
    const list = columns.get(name) ?? [];
    for (const item of items)
      list.push({
        text: known ? item.text : team + ' · ' + item.text,
        refs: validRefs(m.sources, item.refs),
      });
    columns.set(name, list);
  }
  const teamNotes = [...columns]
    .map(([team, items]) => ({ team, items }))
    .sort((a, b) => Number(a.team === unknownTeam) - Number(b.team === unknownTeam));
  return {
    title: result.title,
    summary: result.summary,
    tasks: result.tasks,
    questions: result.questions,
    points,
    teamNotes,
  };
}
