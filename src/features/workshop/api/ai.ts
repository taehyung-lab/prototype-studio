import { minutes, design } from '../model/ai-schema';
import { point, type Meeting, type Version, version } from '../model/meeting';
import { prototypeHtml } from '../model/prototype';
import { reviewRequest } from '../model/revision';

async function run(task: 'minutes' | 'design', input: unknown) {
  const response = await fetch('/__studio/ai', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, msw/passthrough' },
    body: JSON.stringify({ task, input }),
  });
  if (!response.ok) throw Error('AI 요청 실패');
  return response.json() as Promise<unknown>;
}

export async function summarize(m: Meeting, title: string) {
  const sources = m.sources.filter((s) => s.body.trim() && !s.link);
  if (!sources.length) throw Error('본문 필요');
  const result = minutes.parse(await run('minutes', { title, date: m.date, sources }));
  return {
    ...m,
    ...result,
    title: title.trim() || result.title,
    points: result.points.map((text) => point(text)),
    ai: true,
  };
}

export async function generate(m: Meeting, ids: string[], request: string) {
  const { meeting, base, feedback } = reviewRequest(m, ids, request, 'check', false);
  const previous = m.versions.at(-1)?.design;
  const result = design.parse(
    await run('design', {
      meeting,
      base: previous ? { version: base?.version, design: previous } : base,
      feedback,
      request,
    })
  );
  const next: Version = {
    ...version(m, request, 'check', false),
    design: result,
    createdAt: new Date().toISOString(),
    summary: result.summary,
    feedbackIds: feedback.map((c) => c.id),
  };
  next.source = prototypeHtml(next);
  return next;
}
