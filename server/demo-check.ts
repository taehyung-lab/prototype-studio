import type { Demo } from '../src/features/demos/model/demo';
import { stageHtml } from '../src/features/demos/model/demo-html';

/** 묶음 번호(공통 규칙은 rules) → 찾은 문제. */
export type Problems = Record<string, string[]>;

/**
 * 시연의 모든 화면을 실제 브라우저에서 열고 버튼을 눌러 문제를 모은다. 버튼을 누른 뒤 새로 나온 버튼까지 누른다.
 * 오류가 없다는 것은 동작한다는 뜻이지 기획과 맞다는 뜻은 아니다. 내용은 사람이 정리본과 대조한다.
 * AI가 쓴 코드이므로 서버 안에서 실행하지 않고, 외부 통신을 끊은 브라우저에서만 연다.
 */
export async function pressEverything(demo: Demo, signal: AbortSignal): Promise<Problems> {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch().catch(() => {
    throw Object.assign(Error('browser'), { code: 'browser' });
  });
  const stop = () => void browser.close();
  signal.addEventListener('abort', stop);
  const found: Problems = {};
  const add = (unit: string, problem: string) => {
    const list = (found[unit] ??= []);
    if (!list.includes(problem)) list.push(problem);
  };
  const units = Object.keys(demo.scripts);
  const html = stageHtml(demo);
  const worker = async () => {
    for (let unit = units.shift(); unit; unit = units.shift()) {
      const context = await browser.newContext({
        viewport: { width: 1150, height: 950 },
        offline: true,
      });
      const page = await context.newPage();
      page.on('dialog', (d) => void d.dismiss());
      await page.setContent(html);
      const made = await page.evaluate(() => (window as unknown as { made(): string[] }).made());
      for (const s of demo.screens.filter((x) => x.unit === unit)) {
        if (!made.includes(s.id)) {
          add(unit, s.id + ': 화면 코드가 없음');
          continue;
        }
        const run = page.evaluate(press, { id: s.id, originals: s.from.length });
        const late = new Promise<string[]>((_, no) =>
          setTimeout(() => no(Error('20초 안에 끝나지 않음')), 20000)
        );
        try {
          for (const problem of await Promise.race([run, late])) add(unit, problem);
        } catch (e) {
          signal.throwIfAborted();
          add(unit, s.id + ': 멈춤 ' + (e as Error).message.slice(0, 160));
          break;
        }
      }
      await context.close().catch(() => {});
    }
  };
  const rules = async () => {
    const page = await browser.newPage();
    await page.setContent(html);
    for (const problem of await page.evaluate(runExamples, demo.base.rules)) add('rules', problem);
  };
  try {
    await Promise.all([rules(), worker(), worker(), worker(), worker()]);
    signal.throwIfAborted();
    return found;
  } finally {
    signal.removeEventListener('abort', stop);
    await browser.close();
  }
}

/** 공통 규칙을 함께 적은 계산 예로 실행한다. 여러 화면이 쓰므로 하나가 틀리면 모두 틀린다. */
function runExamples(
  rules: { name: string; examples: { args: string; expected: string }[] }[]
): string[] {
  const { Demo } = window as unknown as {
    Demo: { rules: Record<string, (...args: unknown[]) => unknown> };
  };
  return rules.flatMap((r) =>
    r.examples.flatMap(({ args, expected }) => {
      try {
        const got = JSON.stringify(Demo.rules[r.name]!(...(JSON.parse(args) as unknown[])) ?? null);
        return got === JSON.stringify(JSON.parse(expected))
          ? []
          : [`${r.name}${args} 결과 ${got}, 적힌 예는 ${expected}`];
      } catch (e) {
        return [`${r.name}${args} 실행하지 못함: ${(e as Error).message}`];
      }
    })
  );
}

/** 브라우저 안에서 도는 검사. 화면 하나를 처음 상태로 되돌려 가며 버튼을 하나씩 누른다. */
async function press({ id, originals }: { id: string; originals: number }) {
  const { Demo, problems } = window as unknown as {
    Demo: { go(id: string): void };
    problems: string[];
  };
  const stage = document.querySelector<HTMLElement>('#stage')!;
  const modal = document.querySelector<HTMLElement>('#modal')!;
  const wait = () => new Promise((done) => setTimeout(done, 5));
  const buttons = () => [
    ...(modal.hidden ? stage : modal).querySelectorAll<HTMLButtonElement>('button'),
  ];
  const name = (b: HTMLElement) => b.textContent!.trim().slice(0, 30);
  const click = async (b: HTMLButtonElement, path: string) => {
    const before = problems.length;
    b.click();
    await wait();
    for (let i = before; i < problems.length; i++) problems[i] += ' [' + path + ']';
  };
  problems.length = 0;
  Demo.go(id);
  await wait();
  const first = buttons();
  const words = stage.innerText.replace(/\s/g, '').length;
  if (originals > 1 && first.length < 3 && words < 60)
    problems.push(
      id +
        ': 처음 열면 내용이 거의 보이지 않음. 앞 단계(로그인, 대상 선택)를 기본값으로 채워 내용을 보여야 함'
    );
  const names = new Set(first.map(name));
  for (let i = 0; i < Math.min(first.length, 40); i++) {
    Demo.go(id);
    const b = buttons()[i];
    if (!b || b.disabled) continue;
    const label = name(b);
    await click(b, label);
    // 누른 뒤 새로 나온 버튼(팝업, 다음 단계)도 하나씩 누른다.
    const next = buttons()
      .map((x, at) => ({ at, label: name(x) }))
      .filter((x) => !modal.hidden || !names.has(x.label))
      .slice(0, 8);
    for (const { at, label: inner } of next) {
      Demo.go(id);
      buttons()[i]?.click();
      await wait();
      const target = buttons()[at];
      if (target && !target.disabled) await click(target, label + ' > ' + inner);
    }
  }
  return [...problems];
}
