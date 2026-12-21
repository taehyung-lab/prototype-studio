import { minutes, design, layout, timeLimits } from '../model/ai-schema';
import { type Meeting, type Version, version } from '../model/meeting';
import { prototypeHtml } from '../model/prototype';
import { reviewRequest } from '../model/revision';
import { unknownKeys } from '../model/requirements';
import { numberedSources, organizeMinutes } from '../model/organize-minutes';

async function run(task: 'minutes' | 'design' | 'layout', input: unknown) {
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
      image: '캡처 형식이 잘못되었거나 10장을 넘었습니다. 의견 선택을 줄여 보세요.',
      invalid:
        'AI가 반환한 화면 연결이나 응답 형식이 유효하지 않습니다. 요구사항을 나눠 다시 시도하세요.',
    };
    throw Error(
      messages[code] ?? 'Codex에서 결과를 받지 못했습니다. 서버와 네트워크 연결을 확인하세요.'
    );
  }
  return response.json() as Promise<unknown>;
}

/**
 * 회의 자료를 AI로 정리한다. again이면 저장된 회의를 덧붙인 자료와 함께 다시 정리하며 기존 요구사항 키를 유지한다.
 */
export async function summarize(m: Meeting, title: string, again = false) {
  if (!m.sources.some((s) => s.body.trim())) throw Error('본문 필요');
  const result = minutes.parse(
    await run('minutes', {
      title,
      date: m.date,
      teams: m.teams ?? [],
      sources: numberedSources(m.sources),
      existing: again ? m.points.map(({ id, text }) => ({ id, text })) : [],
    })
  );
  const notes = organizeMinutes(m, result, again);
  return { ...m, ...notes, title: title.trim() || notes.title, ai: true };
}

export async function generate(
  m: Meeting,
  ids: string[],
  request: string,
  free = false,
  checkIds: string[] = []
) {
  const { meeting, base, feedback, checklist } = reviewRequest(
    m,
    ids,
    request,
    'check',
    false,
    checkIds
  );
  const previous = m.versions.at(-1)?.design;
  const raw = await run(free ? 'layout' : 'design', {
    meeting,
    base: previous ? { version: base?.version, design: previous } : base,
    feedback,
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
    ...('html' in result ? { layout: result } : { design: result }),
    createdAt: new Date().toISOString(),
    summary: result.summary,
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
