import { analysisParts, partLabel, skippedValues, sourceOutline } from './analysis-parts';
import {
  agenda,
  design,
  layout,
  minutes,
  minutesSection,
  type Agenda,
  type Layout,
  type MinutesResult,
} from './ai-schema';
import { previousContext, roomFor, uncitedLines } from './changed-sources';
import { requireResolved } from './decision';
import { compareDemos, hasDifference, requestOutcomes, toReview } from './demo-diff';
import { version, type Meeting, type Source, type Version } from './meeting';
import { checkMerged, keyedSections } from './merge-sections';
import { organizeMinutes } from './organize-minutes';
import { prototypeHtml } from './prototype';
import { statusOf, unknownKeys } from './requirements';
import {
  draftRecord,
  requestedItems,
  reviewRequest,
  type RequestedItem,
  type RevisionDraft,
} from './revision';

/**
 * AI에 보낼 요청을 만들고 응답을 회의에 반영하는 계산. 실행과 저장은 server/jobs.ts가 한다.
 * read는 응답을 검증해 돌려주며, 통과한 응답만 다음 재시도에서 다시 쓴다.
 */
export type AiTask = 'agenda' | 'minutes' | 'design' | 'layout';
export type AiCall<T> = {
  task: AiTask;
  input: Record<string, unknown>;
  read: (raw: unknown) => T;
  /** 꼭 다뤄야 할 것 가운데 답에 담긴 비율(0~1). 절반이 안 되면 실행기가 한 번 더 묻는다. */
  coverage?: (value: T) => number;
};
/** 자료를 묶음으로 나눠 묻고, 둘 이상이면 merge로 합친다. label은 '2/5 · 회의록'처럼 순서와 자료 종류다. */
export type AnalysisPlan<T> = {
  parts: { label: string; call: AiCall<T> }[];
  merge?: (sections: T[]) => AiCall<T>;
};

function plan<T>(
  task: AiTask,
  read: (raw: unknown) => T,
  sources: Source[],
  context: Record<string, unknown>,
  {
    from = 0,
    readPart = read,
    sent = (sections) => sections,
    check = (result) => result,
    coverage,
  }: {
    /** 새로 읽을 첫 자료. 앞의 자료는 번호만 유지한다. */
    from?: number;
    readPart?: (raw: unknown) => T;
    /** 합칠 때 보내는 묶음 결과와, 합친 결과를 묶음과 대조하는 일. */
    sent?: (sections: T[]) => unknown[];
    check?: (result: T, sections: T[]) => T;
    /** 전체를 정리한 답에만 쓴다. 묶음 하나에는 다룰 안건이 없을 수 있다. */
    coverage?: AiCall<T>['coverage'];
  } = {}
): AnalysisPlan<T> {
  if (!sources.slice(from).some((s) => s.body.trim() || s.image))
    throw Error('읽을 수 있는 내용이 없습니다. 회의 내용이나 문서·이미지를 넣어 주세요.');
  const outline = sourceOutline(sources);
  const parts = analysisParts(sources, {
    from,
    room: roomFor({ ...context, partial: true }) - 1000,
  });
  const single = parts.length === 1;
  return {
    parts: parts.map((part, i) => ({
      label: [i + 1 + '/' + parts.length, partLabel(part, sources)].filter(Boolean).join(' · '),
      call: {
        task,
        read: single ? read : readPart,
        input: { ...context, ...part, ...(!single && { partial: true }) },
        ...(single && { coverage }),
      },
    })),
    ...(!single && {
      merge: (sections: T[]) => ({
        task,
        read: (raw: unknown) => check(read(raw), sections),
        input: { ...context, outline, sections: sent(sections) },
        coverage,
      }),
    }),
  };
}
export const draftPlan = (sources: Source[], title: string, teams: Meeting['teams'] = []) =>
  plan<Agenda>('agenda', (raw) => agenda.parse(raw), sources, { title, teams });

/** from이 있으면 그 자료부터만 새로 읽고, 이전 결정은 원문 근거와 함께 대조하게 한다(changed-sources.ts). */
export function minutesPlan(m: Meeting, from = 0) {
  const removed = (m.removed ?? []).filter((r) => !m.points.some((p) => p.id === r.id));
  const context = {
    title: m.title,
    date: m.date,
    teams: m.teams ?? [],
    decisions: m.points.map(({ id, status, scope, owner, decidedByDeveloper }) => ({
      id,
      status,
      scope,
      owner,
      decidedByDeveloper,
    })),
    existing: m.points.map(({ id, text }) => ({ id, text })),
    ...(removed.length && { removed: removed.map(({ id, text }) => ({ id, text })) }),
  };
  const readPart = (raw: unknown): MinutesResult => minutesSection.parse(raw);
  const merging = {
    from,
    readPart,
    sent: keyedSections,
    check: (result: MinutesResult, sections: MinutesResult[]) =>
      checkMerged(result, sections, m.points),
  };
  // AI가 답을 일찍 끝내 안건 대부분을 빠뜨리는 때가 있다. 안건이 몇 개 안 되면 원문에 없는 것일 수 있어 재지 않는다.
  const coverage = (result: MinutesResult) =>
    m.points.length < 4
      ? 1
      : m.points.filter((p) => result.points.some((x) => x.id === p.id)).length / m.points.length;
  if (!from)
    return plan<MinutesResult>('minutes', (raw) => minutes.parse(raw), m.sources, context, {
      ...merging,
      coverage,
    });
  const { evidence, related } = previousContext(m, from);
  const previous = { summary: m.summary, evidence, related };
  return plan('minutes', readPart, m.sources, { ...context, previous }, merging);
}
export function applyMinutes(m: Meeting, result: MinutesResult, from = 0): Meeting {
  const notes = organizeMinutes(m, result, true, from > 0);
  return { ...m, ...notes, title: m.title.trim() || notes.title, ai: true };
}
/** 이번 분석이 읽지 않았거나 어느 항목에도 잇지 못한 범위. 회의 화면과 시연 기록에 남긴다. */
export function unreadScope(m: Meeting, result: MinutesResult, from = 0) {
  const skipped = skippedValues(m.sources);
  if (!from) return skipped;
  const uncited = uncitedLines(
    m.sources,
    from,
    result.points.flatMap((p) => p.refs)
  );
  return [
    ...skipped,
    '이전 자료 ' + from + '개는 근거 줄과 관련 줄만 다시 읽음',
    ...uncited.slice(0, 20).map((line) => '새 자료에서 항목에 잇지 못한 문장 · ' + line),
    ...(uncited.length > 20
      ? ['새 자료에서 잇지 못한 문장 ' + (uncited.length - 20) + '줄 더']
      : []),
  ];
}

/** 합의된 요구사항에 연결되지 않은 중복 규칙은 AI가 확정이라고 해도 가정으로 표시한다. */
function assumedRules(result: Layout, m: Meeting): Layout {
  if (!result.work) return result;
  const agreed = (id: string) => m.points.some((p) => p.id === id && statusOf(p) === '합의');
  const tables = result.work.tables.map((t) => ({
    ...t,
    unique: t.unique.map((u) => ({ ...u, assumed: u.assumed || !u.points.some(agreed) })),
  }));
  return { ...result, work: { ...result.work, tables } };
}

/** 시연 요청. read는 응답을 새 버전으로 바꾸며, 회의에 없는 요구사항을 연결한 응답은 거절한다. */
export function demoCall(m: Meeting, draft: RevisionDraft, free: boolean): AiCall<Version> {
  requireResolved(m.points);
  const { meeting, evidence, base, feedback, marks, materials, checklist, request, ...rest } =
    reviewRequest(m, draft, 'check', false);
  const { references, unverified, omitted } = rest;
  const previous = m.versions.at(-1);
  // AI가 만든 화면은 앱의 실행 코드가 섞인 HTML 대신 AI가 정한 구성만 보낸다.
  const made =
    (previous?.design && { design: previous.design }) ??
    (previous?.layout && { layout: previous.layout });
  return {
    task: free ? 'layout' : 'design',
    input: {
      meeting,
      evidence,
      base: made
        ? {
            version: base?.version,
            changed: base?.changed,
            removed: base?.removed,
            ...made,
          }
        : base,
      feedback,
      marks,
      materials,
      checklist,
      request,
      ...(references.length && { references }),
      ...(unverified.length && { unverified }),
    },
    read(raw) {
      const parsed = free ? layout.safeParse(raw) : design.safeParse(raw);
      if (!parsed.success)
        throw Error(
          'AI 응답의 화면 연결 또는 데이터 형식에 오류가 있습니다. 요청을 나눠 다시 시도하세요.'
        );
      const result = parsed.data;
      const next: Version = {
        ...version(m, request, 'check', false),
        ...draftRecord(draft),
        requested: requestedItems(m, draft),
        ...('html' in result ? { layout: assumedRules(result, m) } : { design: result }),
        createdAt: new Date().toISOString(),
        summary: result.summary,
        sourceCount: m.sources.length,
        ...(omitted.length ? { omitted } : {}),
        feedbackIds: feedback.map((c) => c.id),
      };
      next.source = prototypeHtml(next);
      const unknown = unknownKeys(next, meeting.points);
      if (unknown.length)
        throw Error(
          'AI가 회의에 없는 요구사항(' +
            unknown.join(', ') +
            ')을 화면에 연결했습니다. 다시 시도하세요.'
        );
      return next;
    },
  };
}
/** left는 화면에서 달라진 것을 확인하지 못해 다음 요청에 남길 것이다. */
export type DemoOutcome =
  | { type: 'version'; version: number; left: RequestedItem[] }
  | { type: 'unchanged'; base: number; explanation?: string };
/**
 * 만든 시연을 회의에 더한다. 이전 버전과 화면도 연결도 같으면 버전을 늘리지 않고 시도한 기록만 남긴다.
 * 회의 정리가 바뀌었으면 화면이 같아도 그 정리로 확인한 버전이므로 저장한다.
 */
export function applyDemo(m: Meeting, v: Version): { meeting: Meeting; outcome: DemoOutcome } {
  const before = m.versions.at(-1);
  const base = m.versions.length;
  let left: RequestedItem[] = [];
  if (before) {
    const diff = compareDemos(before, v);
    if (!hasDifference(diff) && before.revision === m.revision) {
      const attempt = {
        at: new Date().toISOString(),
        base,
        requested: v.requested ?? [],
        summary: v.summary,
      };
      return {
        meeting: { ...m, attempts: [...(m.attempts ?? []), attempt] },
        outcome: { type: 'unchanged', base, explanation: v.summary },
      };
    }
    left = toReview(requestOutcomes(diff, v.requested ?? [], v));
  }
  return {
    meeting: { ...m, versions: [...m.versions, v] },
    outcome: { type: 'version', version: base + 1, left },
  };
}
