import { agenda, minutes, design, layout, timeLimits } from '../model/ai-schema';
import { type Meeting, type Source, type Version, version } from '../model/meeting';
import { prototypeHtml } from '../model/prototype';
import { draftRecord, reviewRequest, type RevisionDraft } from '../model/revision';
import { requireResolved } from '../model/decision';
import { unknownKeys } from '../model/requirements';
import { numberedSources, organizeMinutes } from '../model/organize-minutes';

async function run(task: keyof typeof timeLimits, input: unknown) {
  const response = await fetch('/__studio/ai', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, msw/passthrough' },
    body: JSON.stringify({ task, input }),
  });
  if (!response.ok) {
    const { code } = (await response.json().catch(() => ({ code: '' }))) as { code: string };
    const messages: Record<string, string> = {
      busy: '다른 AI 요청이 실행 중입니다. 완료 후 다시 시도하세요.',
      timeout:
        `AI 실행이 ${timeLimits[task] / 60000}분 제한 시간을 초과했습니다. ` +
        (task === 'minutes'
          ? '자료를 나누어 덧붙이거나 필요한 부분만 남겨 보세요.'
          : '요청할 화면 수를 줄여 보세요.'),
      login: 'Codex 로그인이 필요합니다. 이 컴퓨터에서 로그인하세요.',
      missing: '서버에서 Codex 실행 파일을 찾지 못했습니다. 설치와 실행 경로를 확인하세요.',
      quota: 'Codex 사용 한도에 도달했습니다. 사용량을 확인하세요.',
      size: '전송 자료가 너무 큽니다. 본문은 18만 자, 전체 요청은 12MB보다 작게 줄이세요.',
      image:
        '이미지는 의견·화면 표시 캡처와 붙인 이미지를 합쳐 PNG·JPG 10장까지 보낼 수 있습니다. 일부를 빼 보세요.',
      invalid:
        'AI가 반환한 화면 연결이나 응답 형식이 유효하지 않습니다. 요구사항을 나눠 다시 시도하세요.',
    };
    throw Error(
      messages[code] ?? 'Codex에서 결과를 받지 못했습니다. 서버와 네트워크 연결을 확인하세요.'
    );
  }
  return response.json() as Promise<unknown>;
}

/** 자료 중 화면 이미지(피그마 시안 등). AI에는 materials로 보내고 링크 주소는 보내지 않는다. */
export const sourceImages = (sources: Source[]) =>
  sources.flatMap((s) =>
    s.image ? [{ name: s.name, kind: 'image' as const, image: s.image }] : []
  );
const needsContent = (sources: Source[]) => {
  if (!sources.some((s) => s.body.trim() || s.image)) throw Error('본문 필요');
};

// 큰 자료만 나누어 읽는다. 각 부분의 원래 줄 번호를 유지해 최종 근거를 원문에서 확인한다.
export function analysisParts(sources: Source[]) {
  const text = numberedSources(sources);
  const images = sourceImages(sources);
  const parts: { sources: string; materials: ReturnType<typeof sourceImages> }[] = [];
  let current = '';
  for (const line of text.split('\n')) {
    if (line.length > 110000) throw Error('한 줄이 너무 깁니다. 문단으로 나누어 주세요.');
    if (current.length + line.length > 110000) {
      parts.push({ sources: current, materials: [] });
      current = '';
    }
    current += (current ? '\n' : '') + line;
  }
  if (current) parts.push({ sources: current, materials: [] });
  let index = 0;
  for (const image of images) {
    let part = parts[index];
    if (
      part &&
      (part.materials.length >= 10 ||
        JSON.stringify(part.materials).length + image.image.length > 10000000)
    )
      part = parts[++index];
    if (!part) {
      part = { sources: '', materials: [] };
      parts.push(part);
    }
    part.materials.push(image);
  }
  return parts;
}

async function analyze(
  task: 'agenda' | 'minutes',
  sources: Source[],
  context: Record<string, unknown>
) {
  needsContent(sources);
  const parts = analysisParts(sources);
  if (parts.length === 1) return run(task, { ...context, ...parts[0] });
  const sections = [];
  for (const [i, part] of parts.entries()) {
    try {
      const response = await run(task, { ...context, ...part, partial: true });
      sections.push(task === 'agenda' ? agenda.parse(response) : minutes.parse(response));
    } catch (e) {
      throw Error(
        '자료 묶음 ' +
          (i + 1) +
          '/' +
          parts.length +
          ' 분석 실패 · ' +
          (e instanceof Error ? e.message : '다시 시도하세요.'),
        { cause: e }
      );
    }
  }
  return run(task, { ...context, sections });
}

export async function sketch(sources: Source[], title: string, teams: Meeting['teams'] = []) {
  return agenda.parse(await analyze('agenda', sources, { title, teams }));
}

export async function summarize(m: Meeting, title: string, again = false) {
  const result = minutes.parse(
    await analyze('minutes', m.sources, {
      title,
      date: m.date,
      teams: m.teams ?? [],
      decisions: again
        ? m.points.map(({ id, status, scope, owner, decidedByDeveloper }) => ({
            id,
            status,
            scope,
            owner,
            decidedByDeveloper,
          }))
        : [],
      existing: again ? m.points.map(({ id, text }) => ({ id, text })) : [],
    })
  );
  const notes = organizeMinutes(m, result, again);
  return { ...m, ...notes, title: title.trim() || notes.title, ai: true };
}

export async function generate(m: Meeting, draft: RevisionDraft, free = false) {
  requireResolved(m.points);
  const { meeting, evidence, base, feedback, marks, materials, checklist, request, omitted } =
    reviewRequest(m, draft, 'check', false);
  const previous = m.versions.at(-1)?.design;
  const raw = await run(free ? 'layout' : 'design', {
    meeting,
    evidence,
    base: previous
      ? {
          version: base?.version,
          changed: base?.changed,
          removed: base?.removed,
          design: previous,
        }
      : base,
    feedback,
    marks,
    materials,
    checklist,
    request,
  });
  const parsed = free ? layout.safeParse(raw) : design.safeParse(raw);
  if (!parsed.success)
    throw Error(
      'AI 응답의 화면 연결 또는 데이터 형식에 오류가 있습니다. 요청을 나눠 다시 시도하세요.'
    );
  const result = parsed.data;
  const next: Version = {
    ...version(m, request, 'check', false),
    ...draftRecord(draft),
    ...('html' in result ? { layout: result } : { design: result }),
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
}
