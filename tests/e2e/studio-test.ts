import { randomUUID } from 'node:crypto';
import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';
import '../../server/dom';
import { createJobs, JobError, type AskAI, type Jobs } from '../../server/jobs';
import { runCommand } from '../../server/studio-ai';

/**
 * AI를 쓰는 화면 검사의 공통 준비. 화면이 접수한 작업(/__studio/jobs)을 개발 서버 대신 이 과정에서
 * 실제 실행기(server/jobs.ts)로 처리하고, AI 응답만 각 검사가 화면에 심은 가짜('/__studio/ai')에서 받는다.
 * 그래서 어떤 검사도 Codex를 실행하지 않는다.
 */
async function askPage(context: BrowserContext, ...[task, input, signal]: Parameters<AskAI>) {
  const call = randomUUID();
  const page = () => context.pages().findLast((p) => !p.isClosed());
  signal.addEventListener('abort', () => {
    void page()
      ?.evaluate((id) => window.dispatchEvent(new Event(id)), call)
      .catch(() => {});
  });
  for (;;) {
    signal.throwIfAborted();
    try {
      const reply = await page()!.evaluate(
        async ([task, input, call]) => {
          const stop = new AbortController();
          window.addEventListener(call as string, () => stop.abort());
          const response = await window.fetch('/__studio/ai', {
            method: 'POST',
            body: JSON.stringify({ task, input }),
            signal: stop.signal,
          });
          return { ok: response.ok, body: await response.json().catch(() => ({})) };
        },
        [task, input, call] as const
      );
      if (reply.ok) return reply.body as unknown;
      throw Error((reply.body as { code?: string }).code ?? 'provider');
    } catch (e) {
      // 실제 AI는 화면을 새로고침해도 계속한다. 가짜 응답이 화면에 있으므로 다시 열린 화면에서 이어 묻는다.
      if (!/context was destroyed|navigation|has been closed/i.test(String(e))) throw e;
      await new Promise((done) => setTimeout(done, 100));
    }
  }
}
type Studio = {
  /** 화면과 상관없이 답하는 AI. 정하면 화면의 가짜 대신 쓴다. */
  ask?: AskAI;
  jobs: Jobs;
  /** DB 없는 서버를 껐다 켠 것처럼 메모리의 작업을 잃는다. */
  restart: () => Promise<void>;
};
export const test = base.extend<{ studio: Studio }>({
  studio: [
    async ({ context }, use) => {
      const open = () =>
        createJobs({
          ask: (...call) => (studio.ask ? studio.ask(...call) : askPage(context, ...call)),
        });
      const studio: Studio = {
        jobs: open(),
        async restart() {
          await studio.jobs.close();
          studio.jobs = open();
        },
      };
      await context.route('**/__studio/jobs', async (route) => {
        try {
          const json = await runCommand(studio.jobs, route.request().postData() ?? '');
          await route.fulfill({ json: json ?? null });
        } catch (e) {
          const code = e instanceof JobError ? e.code : 'store';
          await route.fulfill({ status: e instanceof JobError ? 409 : 503, json: { code } });
        }
      });
      await use(studio);
      await studio.jobs.close();
    },
    { auto: true },
  ],
});
export { expect, type Page };
