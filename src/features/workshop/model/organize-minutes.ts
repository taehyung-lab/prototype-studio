import type { MinutesResult as Minutes } from './ai-schema';
import type { Meeting, Point, RemovedPoint, Source, Team, TeamNote } from './meeting';
import { forDemo, keyedPoints, statusOf, usedPoints } from './requirements';
import { needsEvidence, type AgreementState, type PlanCheck } from './agreement';

// AI는 근거 문장을 다시 쓰지 않고 'S2:14'(2번 자료 14번째 줄)처럼 줄 번호만 돌려준다.
// 앱이 그 줄이 실제로 있는지 확인하고 원문 줄을 그대로 보여 준다.
export const unknownTeam = '팀 확인 필요';
const refPattern = /^S(\d+):(\d+)$/;

export function sourceLabel(s: Source, index: number) {
  return ['S' + (index + 1), s.kind ?? '기타', (s.round ?? 1) + '차'].join(' · ');
}
const indexed = new WeakMap<Source, { body: string; lines: string[] }>();
function sourceLines(source: Source) {
  const cached = indexed.get(source);
  if (cached?.body === source.body) return cached.lines;
  const lines = source.body.split('\n');
  indexed.set(source, { body: source.body, lines });
  return lines;
}
/** 'S2:14'를 0부터 세는 자료·줄 번호로 바꾼다. */
export function splitRef(ref: string) {
  const match = refPattern.exec(ref);
  return match ? { source: Number(match[1]) - 1, line: Number(match[2]) - 1 } : undefined;
}
function sourceOf(sources: Source[], ref: string) {
  const at = splitRef(ref);
  const source = at && sources[at.source];
  const line = source && sourceLines(source)[at.line]?.trim();
  return source && line ? { source, line } : undefined;
}
/** 근거 줄의 원문. 없는 자료나 빈 줄을 가리키면 undefined. */
export function evidenceLine(sources: Source[], ref: string) {
  return sourceOf(sources, ref)?.line;
}
/** 띄어쓰기만 다른 문구는 같은 문구로 본다. */
export const sameText = (a: string, b: string) => a.replace(/\s+/g, '') === b.replace(/\s+/g, '');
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
 * 고르지 않은 제안을 그대로 둘지. 이전 문구로 돌아갔거나 이전 근거만 다시 댄 결과, 근거가 없는 같은 제안은
 * 고를 내용을 새로 주지 않는다. 받아들이면 제안이 사라지거나 문구와 다른 근거가 붙는다.
 */
function keepsProposal(
  before: Point,
  next: Point,
  { unsupported, newEvidence, pendingEvidence }: Record<string, boolean>
) {
  const pending = before.review ? before.proposal : undefined;
  if (!pending) return false;
  const toCurrent = sameText(next.text, before.text);
  if (sameText(pending.text, before.text))
    // 문구는 같고 개발 처리나 상태만 바꾸자는 제안이었다.
    return (
      toCurrent &&
      (unsupported! || (next.scope === before.scope && statusOf(next) === statusOf(before)))
    );
  if (toCurrent) return true;
  if (sameText(next.text, pending.text)) return pendingEvidence! && !newEvidence;
  return !newEvidence;
}
/**
 * 기존 항목(before)과 AI가 다시 정리한 항목(p)을 합친다.
 * 시연에 넣었거나 넣을 내용이 달라지면 이전 결정을 유지하고 제안(proposal)과 이유(review)를 남겨 개발자가 고르게 한다.
 * 결정한 문구나 고르지 않은 제안이 같은 문구로 다시 오면 처음 근거를 지키고 새 근거만 더한다.
 * 문구와 근거가 맞는지는 문자열로만 확인하므로, 뜻이 맞는지는 이전 문구·제안·인용을 나란히 보고 사람이 정한다.
 */
function mergePoint(
  sources: Source[],
  id: string,
  before: Point | undefined,
  p: Minutes['points'][number],
  owner: string
): Point {
  const quote = p.quote?.trim() ?? '';
  const wrongQuote =
    p.quote !== undefined &&
    needsEvidence(p.status) &&
    (!quote || !evidenceLine(sources, p.refs[0] ?? '')?.includes(quote));
  const found = wrongQuote ? [] : validRefs(sources, p.refs);
  const unsupported = needsEvidence(p.status) && !found.length;
  const lineOf = (ref: string) => evidenceLine(sources, ref);
  const linesOf = (refs: string[] = []) => new Set(refs.map(lineOf));
  const known = linesOf([...(before?.refs ?? []), ...(before?.pastRefs ?? [])]);
  const newEvidence = found.some((ref) => !known.has(lineOf(ref)));
  const decided = before?.decidedByDeveloper === true;
  // 사용자가 쓴 문구는 덮지 않고 AI의 문구를 제안으로만 남긴다. 새 근거가 결정을 바꾸는 경우는 아래에서 고르게 한다.
  const keepsWording =
    before?.wording === 'user' &&
    !sameText(before.text, p.text) &&
    !(before.refs?.length && newEvidence);
  const text = keepsWording ? before.text : p.text;
  const wordingNote =
    keepsWording && '상세 분석 문구 제안 · ' + p.text + ' · 원문과 뜻이 같은지 확인하세요';
  const textChanged = !!before && !sameText(before.text, text);

  // 같은 문구에 이미 붙은 근거. 이전 결정의 줄만 대던 제안은 새 근거를 찾으면 그 근거로 바꾼다.
  const pending = before?.review ? before.proposal : undefined;
  const pendingEvidence = !!pending?.refs?.some((ref) => !known.has(lineOf(ref)));
  const repeats = !!pending && sameText(pending.text, text);
  const held = [
    ...(before && !textChanged && (decided || pending) ? (before.refs ?? []) : []),
    ...(repeats && (pendingEvidence || !newEvidence) ? (pending.refs ?? []) : []),
  ];
  const heldLines = linesOf(held);
  const added = found.filter((ref) => !known.has(lineOf(ref)) && !heldLines.has(lineOf(ref)));
  const refs = held.length ? [...new Set([...held, ...added])] : found;
  // AI가 합의라고 해도 원문에 있는 근거 줄이 없으면 합의로 두지 않는다.
  const status: AgreementState = needsEvidence(p.status) && !refs.length ? '미확정' : p.status;
  const proposed: Point = {
    id,
    text,
    ...(before?.wording && !textChanged && { wording: before.wording }),
    ...((p.scope ?? before?.scope) && { scope: p.scope ?? before?.scope }),
    refs,
    status,
    ...(owner && { owner }),
    // 개발자가 시연에 직접 넣은 선택은 같은 키로 남아 있는 동안 유지한다.
    ...(before?.included && { included: true }),
    ...(before?.pastRefs && { pastRefs: before.pastRefs }),
  };
  const scopeChanged = !!before?.scope && !!p.scope && before.scope !== p.scope;
  const statusChanged = !!before && statusOf(before) !== status;
  // 합의라면서 인용이 맞지 않는 항목은 상태를 낮추더라도 개발자가 원문을 확인해야 한다.
  const touchesDemo = wrongQuote || forDemo(proposed) || (!!before && forDemo(before));
  const reasons = [
    scopeChanged && '개발 처리 변경 제안 · ' + before.scope + ' → ' + p.scope,
    wrongQuote && '원문 인용과 근거 위치 불일치',
    p.conflict?.trim(),
    decided && (textChanged || (statusChanged && newEvidence)) && '개발자 결정과 다른 제안',
    // 등록 초안처럼 근거가 없던 항목은 자세한 정리에서 처음 근거를 얻으므로 변경으로 보지 않는다.
    touchesDemo &&
      !!before?.refs?.length &&
      textChanged &&
      newEvidence &&
      '기존 문구와 근거가 함께 바뀜',
  ].filter((reason) => typeof reason === 'string' && reason);
  const withLine = (ref: string) => ref + ' ' + lineOf(ref);
  const unseen = (reason?: string | false) => !!reason && !before?.review?.includes(reason);
  if (before && keepsProposal(before, proposed, { unsupported, newEvidence, pendingEvidence })) {
    // 이전 문구를 지지하는 새 근거는 고를 때 볼 수 있게 이유에 적는다.
    const pendingLines = linesOf(pending?.refs);
    const support = added
      .filter((ref) => !pendingLines.has(lineOf(ref)))
      .map((ref) => '현재 내용의 새 근거 · ' + withLine(ref));
    const more = [p.conflict?.trim(), ...support].filter(unseen);
    return { ...before, review: [before.review, ...more].join(' / ') };
  }
  // 확인하지 않은 이유는 다음 정리에서 언급되지 않아도 남긴다.
  if (!reasons.length && before?.review) reasons.push(before.review);
  if (reasons.length && wordingNote) reasons.push(wordingNote);
  const reason = (repeats ? [before!.review, ...reasons.filter(unseen)] : reasons).join(' / ');

  if (reason && (touchesDemo || before?.review)) {
    if (!before) return { ...proposed, review: reason };
    const { id: _id, included: _included, ...content } = proposed;
    const shownQuote = (repeats && held.length && pending.quote) || quote;
    return {
      ...before,
      // 근거를 확인한 적 없는 초안은 인용까지 틀리면 합의로 두지 않는다.
      ...(wrongQuote && !decided && !before.refs?.length && { status: '미확정' as const }),
      question: undefined,
      review: reason,
      proposal: { ...content, ...(shownQuote && { quote: shownQuote }) },
    };
  }
  const keepBefore = before && (decided || scopeChanged);
  const note =
    reason ||
    (decided && statusChanged ? '개발자 결정과 다름 · 제안 상태 ' + status : '') ||
    // 확인한 결정에 새 근거가 붙으면 막지는 않되, 문구와 맞는지 볼 수 있게 알린다.
    (decided && held.length && added.length
      ? '결정에 더한 새 근거 · ' + added.map(withLine).join(', ')
      : '');
  return {
    ...(keepBefore
      ? { ...before, refs: textChanged || scopeChanged ? before.refs : refs }
      : proposed),
    question: (reason ? note : [wordingNote, note].filter(Boolean).join(' / ')) || undefined,
  };
}
/**
 * 사용자가 뺀 안건을 정리가 다시 찾았을 때. 시연에 되돌리지 않고 보류로 두어 뺀 이유를 확인하게 한다.
 * 전에 없던 근거가 새로 나왔으면 undefined를 돌려주고, 보통의 변경처럼 이전 결정과 비교해 고르게 한다.
 */
function staysRemoved(
  sources: Source[],
  out: RemovedPoint,
  before: Point | undefined,
  p: Minutes['points'][number],
  owner: string
): Point | undefined {
  const refs = validRefs(sources, p.refs);
  if (before) {
    const lines = new Set(before.refs?.map((ref) => evidenceLine(sources, ref)));
    const settled = before.scope === '보류' || before.scope === '제외';
    return settled && refs.every((ref) => lines.has(evidenceLine(sources, ref)))
      ? before
      : undefined;
  }
  return {
    id: out.id,
    text: p.text,
    refs,
    status: needsEvidence(p.status) && !refs.length ? '미확정' : p.status,
    scope: p.scope === '제외' ? '제외' : '보류',
    ...(owner && { owner }),
    question:
      '이번 초안에서 뺀 안건이 자료에서 다시 발견됨 · ' +
      (out.reason ? '뺀 이유: ' + out.reason : '뺀 이유를 확인하세요'),
  };
}
/**
 * AI 정리 결과를 회의 정리로 바꾼다.
 * keep: 이미 저장한 회의를 다시 정리하면 기존 요구사항 키를 유지한다. 등록 중이면 false.
 * onlyChanged: 바뀐 자료만 읽은 결과라 돌아오지 않은 항목은 누락이 아니라 그대로인 것이다.
 */
export function organizeMinutes(m: Meeting, result: Minutes, keep: boolean, onlyChanged = false) {
  const existing = keep ? m.points : [];
  const used: Point[] = keep ? usedPoints(m) : m.versions.flatMap((v) => v.notes.points);
  const kept = new Set<string>();
  const removed = keep ? (m.removed ?? []) : [];
  const removedAs = (p: Minutes['points'][number]) =>
    removed.find((r) => r.id === p.id) ??
    (existing.some((e) => e.id === p.id)
      ? undefined
      : removed.find((r) => sameText(r.text, p.text)));
  const drafted = result.points.flatMap((p) => {
    const known = existing.some((e) => e.id === p.id) ? p.id : removedAs(p)?.id;
    // 뺀 안건을 두 번 돌려주면 두 번째가 새 안건으로 되살아나므로 버린다.
    if (known && kept.has(known)) return removedAs(p) ? [] : [{ ...p, id: '' }];
    if (known) kept.add(known);
    return [{ ...p, id: known ?? '' }];
  });
  const fresh = keyedPoints(
    drafted.filter((p) => !p.id).map((p) => p.text),
    [...used, ...existing]
  );
  const registered = (m.teams ?? []).map((t) => t.name);
  const hasPlan = m.sources.some((s) => s.kind === '개발 기획' && s.body.trim());
  const points = drafted.map((p) => {
    const id = p.id || fresh.shift()!.id;
    const before = existing.find((x) => x.id === id);
    const plan = hasPlan && p.plan.state ? checkPlan(m.sources, p.plan) : undefined;
    const owner = ownerOf(p.owner, registered);
    const out = removed.find((r) => r.id === id);
    const next =
      (out && staysRemoved(m.sources, out, before, p, owner)) ||
      mergePoint(m.sources, id, before, p, owner);
    return {
      ...next,
      ...(p.note && { question: [next.question, p.note].filter(Boolean).join(' / ') }),
      ...(plan ? { plan } : onlyChanged && before?.plan && { plan: before.plan }),
    };
  });

  for (const p of existing) {
    if (kept.has(p.id)) continue;
    if (onlyChanged) {
      points.push(p);
      continue;
    }
    const reason = p.review ?? '상세 분석에서 누락 · 기존 내용 확인 필요';
    // 등록 초안에서 온 안건은 근거를 찾은 적이 없다. 유지하기로 고르면 시연에는 넣되 합의로 적지 않는다.
    const ungrounded = !p.decidedByDeveloper && !p.refs?.length && (p.refs || p.wording);
    const next: Point = ungrounded
      ? { ...p, status: '미확정', ...(forDemo(p) && { included: true }) }
      : p;
    points.push(
      forDemo(p) || p.review ? { ...next, review: reason } : { ...next, question: reason }
    );
  }
  if (m.userSet?.order && keep) {
    const place = (p: Point) => {
      const at = existing.findIndex((e) => e.id === p.id);
      return at < 0 ? existing.length : at;
    };
    points.sort((a, b) => place(a) - place(b));
  }
  const ownSummary = keep && !!m.userSet?.summary && !!m.summary.trim();
  const columns = new Map<string, TeamNote['items']>(registered.map((name) => [name, []]));
  if (onlyChanged) for (const { team, items } of m.teamNotes ?? []) columns.set(team, [...items]);
  const joined = (before: string, after: string) =>
    onlyChanged ? [before, after].filter((x) => x.trim()).join('\n') : after;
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
    summary: ownSummary ? m.summary : result.summary,
    summaryProposal:
      ownSummary && !sameText(result.summary, m.summary) ? result.summary : undefined,
    tasks: joined(m.tasks, result.tasks),
    questions: joined(m.questions, result.questions),
    points,
    teamNotes,
  };
}
