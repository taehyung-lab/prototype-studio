import type { Demo } from '../src/features/demos/model/demo';
import { stageHtml } from '../src/features/demos/model/demo-html';
import { compareView, viewItems, viewsOf, type Seen } from '../src/features/demos/model/source';

/** 묶음 번호(공통 규칙은 rules) → 찾은 문제. */
export type Problems = Record<string, string[]>;

/**
 * 시연의 모든 화면을 시안 상태마다 실제 브라우저에서 열어, 항목이 시안과 글에 있는 것과 같은지 맞춰 보고 버튼을 눌러 본다.
 * 버튼을 누른 뒤 새로 나온 버튼까지 누른다. 배치와 아이콘, 동작의 뜻이 기획과 맞는지는 사람이 정리본과 대조한다.
 * source는 자료의 모든 글이다. 화면에 나온 글이 여기에도 시안에도 없으면 지어낸 것이다.
 * AI가 쓴 코드이므로 서버 안에서 실행하지 않고, 외부 통신을 끊은 브라우저에서만 연다.
 */
export async function pressEverything(
  demo: Demo,
  signal: AbortSignal,
  source = ''
): Promise<Problems> {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch().catch(() => {
    throw Object.assign(Error('browser'), { code: 'browser' });
  });
  const stop = () => void browser.close();
  signal.addEventListener('abort', stop);
  const found: Problems = {};
  /** 오류가 난 자리의 코드를 붙인다. 위치를 모르면 고칠 곳을 찾지 못한다. */
  const locate = (problem: string) =>
    problem.replace(/ @([a-z]+\d+):(\d+):(\d+)/, (_, unit: string, line: string, at: string) => {
      const code = (demo.scripts[unit] ?? '').split('\n')[+line - 1] ?? '';
      const start = +at - (line === '1' ? 1 : 0);
      return ' · 코드: ' + code.slice(Math.max(0, start - 80), start + 60).trim();
    });
  const add = (unit: string, message: string) => {
    const problem = locate(message);
    const list = (found[unit] ??= []);
    if (!list.includes(problem)) list.push(problem);
  };
  const units = Object.keys(demo.scripts);
  const html = stageHtml(demo);
  const known = [
    source,
    ...Object.values(demo.items).flatMap((list) => list.map((x) => x.text + ' ' + x.value)),
    ...demo.notes.map((n) => n.text),
    ...demo.base.tables.flatMap((t) => t.rows.flat()),
  ].join(' ');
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
        const views: {
          items: ReturnType<typeof viewItems>;
          view: string;
          seen: Seen & { failed: boolean };
        }[] = [];
        try {
          for (const view of viewsOf(s)) {
            const run = page.evaluate(press, { id: s.id, view });
            const late = new Promise<never>((_, no) =>
              setTimeout(() => no(Error('20초 안에 끝나지 않음')), 20000)
            );
            const { problems, seen } = await Promise.race([run, late]);
            for (const problem of problems) add(unit, problem);
            views.push({ view, seen, items: viewItems(demo, view) });
          }
        } catch (e) {
          signal.throwIfAborted();
          add(unit, s.id + ': 멈춤 ' + (e as Error).message.slice(0, 160));
          break;
        }
        // 글로 더한 항목은 그 화면의 어느 상태에든 있으면 된다. 팝업 시안에까지 되풀이하지 않는다.
        const used = new Set(views.flatMap((v) => v.seen.controls.map((c) => c.from)));
        for (const { view, seen, items } of views) {
          const here = new Set(seen.controls.map((c) => c.from));
          const due = items.filter(
            (x) => here.has(x.id) || demo.items[view]?.includes(x) || !used.has(x.id)
          );
          // 그리지 못한 상태는 그 오류만 알린다. 모든 항목이 빠졌다고 하면 원인이 묻힌다.
          if (seen.failed) continue;
          if (items.length && (demo.items[view] || !s.from.length))
            for (const problem of compareView(seen, due, known))
              add(unit, `${s.id} ${view}: ${problem}`);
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
async function press({ id, view }: { id: string; view: string }) {
  const { Demo, problems } = window as unknown as {
    Demo: { go(id: string, ctx: { view: string }): void };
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
  const open = () => Demo.go(id, { view });
  problems.length = 0;
  open();
  await wait();
  const first = buttons();
  const root = modal.hidden ? stage : modal;
  const visible = (e: Element) => e.getClientRects().length > 0;
  const written = (e: Element) => (e.textContent ?? '').replace(/\s+/g, ' ').trim();
  const seen: Seen & { failed: boolean } = {
    controls: [],
    texts: [],
    failed: problems.some((p) => p.includes('그리지 못함')),
  };
  for (const e of root.querySelectorAll<HTMLElement>(
    'button,a,input,select,textarea,th,[role=tab]'
  )) {
    const field = e.matches('input,select,textarea') ? (e as HTMLInputElement) : undefined;
    if (!visible(e) || field?.type === 'hidden' || (e.tagName === 'TH' && !written(e))) continue;
    seen.controls.push({
      from: e.dataset.from ?? '',
      name:
        e.getAttribute('aria-label') ||
        (field
          ? [...(field.labels ?? [])].map(written).join(' ') || field.placeholder
          : written(e)),
      group: e.matches('th')
        ? '열'
        : e.matches('select')
          ? '선택상자'
          : e.matches('[type=checkbox],[type=radio]')
            ? '고르기'
            : field
              ? '입력'
              : '누르기',
    });
  }
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const e = n.parentElement!;
    if (n.nodeValue!.trim() && visible(e) && !e.closest('button,a,select,textarea,th,style,.tag'))
      seen.texts.push(n.nodeValue!.trim());
  }
  const names = new Set(first.map(name));
  for (let i = 0; i < Math.min(first.length, 40); i++) {
    open();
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
      open();
      buttons()[i]?.click();
      await wait();
      const target = buttons()[at];
      if (target && !target.disabled) await click(target, label + ' > ' + inner);
    }
  }
  return { problems: [...problems], seen };
}
