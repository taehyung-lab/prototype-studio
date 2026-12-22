import type { z } from 'zod';
import type { minutes } from './ai-schema';
import type { Meeting, Point, Source, Team, TeamNote } from './meeting';
import { keyedPoints, usedPoints } from './requirements';
import { needsEvidence, type AgreementState, type PlanCheck } from './agreement';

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
const indexed = new WeakMap<Source, { body: string; lines: string[] }>();
function sourceLines(source: Source) {
  const cached = indexed.get(source);
  if (cached?.body === source.body) return cached.lines;
  const lines = source.body.split('\n');
  indexed.set(source, { body: source.body, lines });
  return lines;
}
function sourceOf(sources: Source[], ref: string) {
  const match = refPattern.exec(ref);
  if (!match) return undefined;
  const source = sources[Number(match[1]) - 1];
  const line = source && sourceLines(source)[Number(match[2]) - 1]?.trim();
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
 * 다음 담당. '운영팀·개발팀'처럼 여러 팀이 함께 맡을 수 있다. 참석 팀을 적었으면 모든 팀이 그 안에 있어야 하고,
 * 하나라도 모르는 이름(사람 이름, 등록하지 않은 팀)이면 '팀 확인 필요'로 둔다.
 */
function ownerOf(raw: string, registered: string[]) {
  const teams = raw
    .split(/[·,/]/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (!teams.length) return '';
  return !registered.length || teams.every((t) => registered.includes(t))
    ? teams.join('·')
    : unknownTeam;
}
/** 개발 기획 대조. 반영·일부라고 해도 개발 기획 자료의 줄을 근거로 대지 못하면 '확인 안 됨'으로 둔다. */
function checkPlan(sources: Source[], plan: Minutes['points'][number]['plan']): PlanCheck {
  const refs = plan.refs.filter((ref) => sourceOf(sources, ref)?.source.kind === '개발 기획');
  const state = plan.state === '' || !refs.length ? '확인 안 됨' : plan.state;
  return { state, note: plan.note.trim(), refs };
}
// 회차 제목 줄: '10월 22일(목) - 워크샵 7회차 (주제…)', '3회차 회의 종합'처럼 줄 첫머리(날짜·워크숍 뒤)에 n회차가 오고 문장으로 끝나지 않는다.
// 문장 속 회차는 제목으로 보지 않는다: '1일 2회차 공연은…'(날짜 뒤 '-' 없음), '3회차에서 정한 대로…'(회차에 조사가 붙음),
// '3회차 때 정한 순서도 그대로 둔다.'(마침표로 끝남).
const sessionHeading =
  /^(?:\d{1,2}월\s*\d{1,2}일\S*\s*[-–]\s*)?(?:워크[샵숍]\s*)?(\d+)\s*회차(?=$|[\s(:\-–])/;
const sentenceEnd = /[.。]$|[다요]$/;
const headingSession = (line: string) =>
  sentenceEnd.test(line) ? undefined : sessionHeading.exec(line)?.[1];
/**
 * 근거 줄이 나온 회의 차수. 한 문서에 여러 회차가 이어 적힌 경우(예: 워크숍 1~10회차 회의록)가 많아
 * 근거 줄 위로 가장 가까운 회차 제목 줄을 찾고, 없으면 자료의 차수를 쓴다.
 */
export function sessionOf(sources: Source[], ref: string) {
  const match = refPattern.exec(ref);
  const source = match && sources[Number(match[1]) - 1];
  if (!source) return undefined;
  if (source.kind === '합의서') return '합의서';
  const lines = sourceLines(source);
  for (let i = Math.min(lines.length, Number(match[2])) - 1; i >= 0; i--) {
    const found = headingSession(lines[i]!.trim());
    if (found) return found + '회차';
  }
  return (source.round ?? 1) + '차';
}
/** 근거에 합의서 줄이 있는지. 합의서로 확인한 항목은 추적표에 따로 표시한다. */
export function inAgreementDoc(sources: Source[], refs: string[] = []) {
  return refs.some((ref) => sourceOf(sources, ref)?.source.kind === '합의서');
}
/**
 * AI 정리 결과를 회의 정리로 바꾼다.
 * keep: 이미 저장한 회의를 다시 정리하면 기존 요구사항 키를 유지한다. 등록 중이면 false.
 */
export function organizeMinutes(m: Meeting, result: Minutes, keep: boolean) {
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
  const registered = (m.teams ?? []).map((t) => t.name);
  const hasPlan = m.sources.some((s) => s.kind === '개발 기획' && s.body.trim());
  const points = drafted.map((p): Point => {
    const wrongQuote =
      p.quote !== undefined &&
      needsEvidence(p.status) &&
      (!p.quote.trim() || !evidenceLine(m.sources, p.refs[0] ?? '')?.includes(p.quote.trim()));
    const refs = wrongQuote ? [] : validRefs(m.sources, p.refs);
    const id = p.id || fresh.shift()!.id;
    // 개발자의 선택(시연에 포함, 직접 고친 상태·담당)은 같은 키로 남은 요구사항에 그대로 둔다.
    const before = keep ? m.points.find((x) => x.id === id) : undefined;
    const included = before?.included === true;
    const decided = before?.decidedByDeveloper === true;
    // AI가 합의라고 해도 원문에 있는 근거 줄이 없으면 합의로 두지 않는다.
    const proposed: AgreementState = needsEvidence(p.status) && !refs.length ? '미확정' : p.status;
    const status = decided ? (before.status ?? '합의') : proposed;
    const owner = decided ? before.owner : ownerOf(p.owner, registered);
    const changed =
      decided &&
      before &&
      (before.text !== p.text ||
        before.status !== proposed ||
        (before.scope && before.scope !== p.scope));
    const scopeChanged = before?.scope && p.scope && before.scope !== p.scope;
    const review = scopeChanged
      ? '개발 처리 변경 제안 · ' + before.scope + ' → ' + p.scope
      : wrongQuote
        ? '원문 인용과 근거 위치 불일치'
        : p.conflict ||
          (changed
            ? '개발자 결정과 다름 · 제안 ' +
              p.text +
              ' (' +
              proposed +
              ' / ' +
              (p.scope ?? '미지정') +
              ')'
            : '');
    const scope = before?.scope && (decided || !p.scope || scopeChanged) ? before.scope : p.scope;
    const plan = hasPlan && p.plan.state ? checkPlan(m.sources, p.plan) : undefined;
    return {
      id,
      text: (changed || scopeChanged) && before ? before.text : p.text,
      ...(scope && { scope }),
      ...(review && { review }),
      refs: (changed || scopeChanged) && before?.refs ? before.refs : refs,
      status,
      ...(owner && { owner }),
      ...(plan && { plan }),
      ...(included && { included }),
      ...(decided && { decidedByDeveloper: true }),
    };
  });

  for (const p of existing) {
    if (!kept.has(p.id)) points.push({ ...p, review: '상세 분석에서 누락 · 기존 내용 확인 필요' });
  }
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
