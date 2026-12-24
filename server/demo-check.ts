import type { Demo, Screen } from '../src/features/demos/model/demo';
import { stageHtml } from '../src/features/demos/model/demo-html';
import {
  compareView,
  textsOf,
  unknownTexts,
  viewItems,
  viewsOf,
  type Seen,
} from '../src/features/demos/model/source';

/** 묶음 번호(공통 규칙은 rules) → 찾은 문제. */
export type Problems = Record<string, string[]>;
/**
 * problems는 틀린 것이 분명해 자동으로 고칠 것이고, unsure는 맞는지 틀린지 앱이 가릴 수 없어 사람이 볼 것이다.
 * 둘 다 비어야 통과다.
 */
export type Checked = { problems: Problems; unsure: string[] };

/**
 * 시연의 모든 화면을 시안 상태마다 실제 브라우저에서 열어, 항목이 시안과 글에 있는 것과 같은지 맞춰 보고 버튼을 눌러 본다.
 * 버튼을 누른 뒤 새로 나온 버튼까지 누른다. 배치와 아이콘, 동작의 뜻이 기획과 맞는지는 사람이 정리본과 대조한다.
 * 저장하는 버튼은 칸을 채운 뒤 눌러 공통 자료가 바뀌는지 본다. 자료의 규칙이 막은 것일 수 있어, 아무 반응이 없을 때만 문제로 본다.
 * source는 자료의 모든 글이다. 화면에 나온 글이 여기에도 시안에도 없으면 지어낸 것이다.
 * AI가 쓴 코드이므로 서버 안에서 실행하지 않고, 외부 통신을 끊은 브라우저에서만 연다.
 */
export async function pressEverything(
  demo: Demo,
  signal: AbortSignal,
  source = ''
): Promise<Checked> {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch().catch(() => {
    throw Object.assign(Error('browser'), { code: 'browser' });
  });
  const stop = () => void browser.close();
  signal.addEventListener('abort', stop);
  const found: Problems = {};
  const unsure = new Set<string>();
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
  /** 화면을 누르다 난 문제. 끝의 #묶음이 틀린 코드의 자리이고, 없으면 그때 열려 있던 화면의 묶음이다. */
  const report = (raw: string, pressed: string) => {
    const by = / #([a-z]+\d+)(?= \[|$)/.exec(raw)?.[1];
    const opened = raw.slice(0, raw.indexOf(':'));
    const unit = demo.screens.find((s) => s.id === opened)?.unit ?? '';
    const from = opened === pressed ? '' : ' (' + pressed + '에서)';
    const owner = [by, unit].find((x) => x && demo.scripts[x] !== undefined);
    add(owner ?? Object.keys(demo.scripts)[0]!, raw.replace(/ #[a-z]+\d+(?= \[|$)/, '') + from);
  };
  const units = Object.keys(demo.scripts);
  /** 시안 그림을 쓰는 화면은 빈 그림을 깔아, 사람이 보는 것과 같은 배치로 눌러 본다. */
  const blank = Object.fromEntries(
    Object.entries(demo.layout ?? {}).flatMap(([view, { picture }]) =>
      picture ? [[view, picture.pieces.map(() => 'data:,')]] : []
    )
  );
  const html = stageHtml(demo);
  const known = [
    source,
    ...Object.values(demo.items).flat().flatMap(textsOf),
    ...demo.notes.map((n) => n.text),
    ...demo.base.tables.flatMap((t) => t.rows.flat()),
  ].join(' ');
  const titleOf = (s: Screen) => s.menu + ' > ' + s.title;
  /** 누른 뒤에 나온 것. 시안에 없는 확인 창일 수도 있어 문제로 단정하지 않는다. */
  const surprises = new Map<string, Set<string>>();
  const noteAfter = (after: After[]) => {
    for (const { screen, from, name, group } of after) {
      const s = demo.screens.find((x) => x.id === screen);
      const read = s && viewsOf(s).flatMap((v) => viewItems(demo, v));
      if (!s || !viewsOf(s).some((v) => demo.items[v]?.length) || read!.some((x) => x.id === from))
        continue;
      if (!name || !unknownTexts([name], known).length) continue;
      const list = surprises.get(titleOf(s)) ?? new Set();
      surprises.set(titleOf(s), list.add(group + ' ' + name));
    }
  };
  const worker = async () => {
    for (let unit = units.shift(); unit; unit = units.shift()) {
      let stuck = false;
      const context = await browser.newContext({
        viewport: { width: 1150, height: 950 },
        offline: true,
      });
      const page = await context.newPage();
      page.on('dialog', (d) => void d.dismiss());
      await page.setContent(html);
      const made = await page.evaluate((pictures) => {
        const w = window as unknown as {
          made(): string[];
          start: string;
          Demo: { db: object; pictures: object };
        };
        w.Demo.pictures = pictures;
        w.start = JSON.stringify(w.Demo.db);
        return w.made();
      }, blank);
      const inTime = <T>(run: Promise<T>) => {
        let timer: NodeJS.Timeout;
        const late = new Promise<never>((_, no) => {
          timer = setTimeout(() => no(Error('20초 안에 끝나지 않음')), 20000);
        });
        return Promise.race([run, late]).finally(() => clearTimeout(timer));
      };
      const opened: Screen[] = [];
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
        const dead = new Set<string>();
        let unpressed = 0;
        let others = false;
        try {
          for (const view of viewsOf(s)) {
            const { problems, seen, after, idle, left, more } = await inTime(
              page.evaluate(press, { id: s.id, view, dead: [...dead] })
            );
            for (const problem of problems) report(problem, s.id);
            noteAfter(after);
            idle.forEach((x) => dead.add(x));
            unpressed += left;
            others ||= more;
            views.push({ view, seen, items: viewItems(demo, view) });
          }
        } catch (e) {
          signal.throwIfAborted();
          add(unit, s.id + ': 멈춤 ' + (e as Error).message.slice(0, 160));
          stuck = true;
          const rest = demo.screens.filter(
            (x) => x.unit === unit && !opened.includes(x) && x !== s
          );
          if (rest.length)
            unsure.add(`${rest.map(titleOf).join(', ')}: 앞 화면이 멈춰 열어 보지 못함`);
          break;
        }
        opened.push(s);
        if (dead.size)
          unsure.add(
            `${titleOf(s)}: 눌러도 아무 변화가 없는 버튼 — ${[...dead].join(', ')}${others ? ' 등' : ''}`
          );
        if (unpressed) unsure.add(`${titleOf(s)}: 버튼이 많아 ${unpressed}개는 눌러 보지 못함`);
        const unread = views.filter(({ view, items }) =>
          s.from.length ? !demo.items[view]?.length : !items.length
        );
        if (unread.length)
          unsure.add(
            `${titleOf(s)}: ${s.from.length ? `시안 ${unread.length}장에서 읽은 항목이` : '글에서 찾은 항목이'} 없어 자료에 있는 것만 있는지 맞춰 보지 못함`
          );
        const hints = unknownTexts(
          views.filter((v) => !unread.includes(v)).flatMap((v) => v.seen.hints),
          known
        );
        if (hints.length)
          unsure.add(
            `${titleOf(s)}: 자료에 없는 선택지·안내 글 — ${hints.slice(0, 12).join(', ')}`
          );
        // 글로 더한 항목은 그 화면의 어느 상태에든 있으면 된다. 팝업 시안에까지 되풀이하지 않는다.
        const used = new Set(views.flatMap((v) => v.seen.controls.map((c) => c.from)));
        for (const { view, seen, items } of views) {
          const here = new Set(seen.controls.map((c) => c.from));
          const due = items.filter(
            (x) => here.has(x.id) || demo.items[view]?.includes(x) || !used.has(x.id)
          );
          // 그리지 못한 상태는 그 오류만 알린다. 모든 항목이 빠졌다고 하면 원인이 묻힌다.
          if (seen.failed) continue;
          if (!unread.some((v) => v.view === view))
            for (const problem of compareView(seen, due, known))
              add(unit, `${s.id} ${view}: ${problem}`);
        }
      }
      // 저장해 보면 자료가 바뀌므로, 시안과 모두 맞춰 본 뒤에 한다.
      for (const s of stuck ? [] : opened)
        for (const view of viewsOf(s))
          try {
            const tried = await inTime(page.evaluate(trySaving, { id: s.id, view }));
            for (const problem of tried.problems) report(problem, s.id);
            for (const x of tried.unsure) unsure.add(`${titleOf(s)}: ${x}`);
          } catch (e) {
            signal.throwIfAborted();
            unsure.add(`${titleOf(s)}: 저장해 보다 멈춤 ${(e as Error).message.slice(0, 100)}`);
            break;
          }
      await context.close().catch(() => {});
    }
  };
  const rules = async () => {
    const bare = demo.base.rules.filter((r) => !r.examples.length).map((r) => r.meaning || r.name);
    if (bare.length) unsure.add('계산 예가 없어 맞는지 확인하지 못한 규칙 — ' + bare.join(', '));
    const page = await browser.newPage();
    await page.setContent(html);
    for (const problem of await page.evaluate(runExamples, demo.base.rules)) add('rules', problem);
  };
  try {
    await Promise.all([rules(), worker(), worker(), worker(), worker()]);
    signal.throwIfAborted();
    for (const [title, list] of surprises)
      unsure.add(
        `${title}: 누르면 나오는 것 중 자료에 없는 항목 — ${[...list].slice(0, 12).join(', ')}`
      );
    return { problems: found, unsure: [...unsure].sort() };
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

type After = { screen: string } & Seen['controls'][number];
/** 브라우저 안에서 도는 검사. 화면 하나를 처음 상태로 되돌려 가며 버튼을 하나씩 누른다. */
async function press({ id, view, dead }: { id: string; view: string; dead: string[] }) {
  const { Demo, problems, at, writes, start } = window as unknown as {
    Demo: {
      go(id: string, ctx: { view: string }): void;
      db: Record<string, Record<string, string>[]>;
      context: object;
    };
    problems: string[];
    at(): { screen: string };
    writes(): number;
    start: string;
  };
  const stage = document.querySelector<HTMLElement>('#stage')!;
  const modal = document.querySelector<HTMLElement>('#modal')!;
  const toast = document.querySelector<HTMLElement>('#toast')!;
  const wait = (ms = 5) => new Promise((done) => setTimeout(done, ms));
  const buttons = () => [
    ...(modal.hidden ? stage : modal).querySelectorAll<HTMLButtonElement>('button'),
  ];
  const name = (b: HTMLElement) => b.textContent!.trim().slice(0, 30);
  /** 바로 반응하지 않은 버튼과 그 자리(앞에 누를 버튼, 버튼). 다 누른 뒤에 이것만 기다려 본다. */
  const still = new Map<string, number[]>();
  const click = async (b: HTMLButtonElement, path: string, again: number[], patient = false) => {
    const before = problems.length;
    toast.hidden = true;
    const state = () => {
      let context = '';
      try {
        context = JSON.stringify(Demo.context);
      } catch {
        // 비교할 수 없는 값이면 화면만 본다.
      }
      const shown = (modal.hidden ? stage : modal).innerHTML;
      return [writes(), toast.hidden, modal.hidden, context, JSON.stringify(at()), shown].join('|');
    };
    // 이미 골라 둔 탭은 다시 눌러도 바뀌지 않는 것이 맞다.
    const chosen = b.matches(
      '[aria-selected=true],[aria-current],[aria-pressed=true],.active,.on,.selected'
    );
    const was = state();
    b.click();
    await wait();
    if (!chosen && state() === was && problems.length === before) {
      if (!patient) still.set(path, again);
      else {
        // 조금 뒤에 바뀌는 화면일 수 있다.
        for (let t = 0; t < 8 && state() === was; t++) await wait(50);
        if (state() === was && problems.length === before) idle.add(path);
      }
    }
    for (let i = before; i < problems.length; i++) problems[i] += ' [' + path + ']';
  };
  const idle = new Set<string>();
  let left = 0;
  /** 앞에서 누른 것이 자료를 바꿨으면 되돌린다. 지운 행 때문에 다음 화면의 항목이 빠져 보이지 않게 한다. */
  let clean = -1;
  const open = () => {
    if (writes() !== clean) {
      const tables = JSON.parse(start) as Record<string, Record<string, string>[]>;
      for (const [table, rows] of Object.entries(tables))
        Demo.db[table]!.splice(0, Infinity, ...rows);
      clean = writes();
    }
    Demo.go(id, { view });
  };
  problems.length = 0;
  open();
  await wait();
  const first = buttons();
  const root = modal.hidden ? stage : modal;
  const visible = (e: Element) => e.getClientRects().length > 0;
  const written = (e: Element) => (e.textContent ?? '').replace(/\s+/g, ' ').trim();
  const controls = (within: HTMLElement) => {
    const list: Seen['controls'] = [];
    for (const e of within.querySelectorAll<HTMLElement>(
      'button,a,input,select,textarea,th,[role=tab]'
    )) {
      const field = e.matches('input,select,textarea') ? (e as HTMLInputElement) : undefined;
      if (!visible(e) || field?.type === 'hidden' || (e.tagName === 'TH' && !written(e))) continue;
      const label = e.getAttribute('aria-label') ?? '';
      list.push({
        from: e.dataset.from ?? '',
        // 버튼과 열은 보이는 글이 이름이다. 숨은 이름은 글자가 없는 아이콘에만 쓴다.
        name: field
          ? label || [...(field.labels ?? [])].map(written).join(' ') || (field.placeholder ?? '')
          : /[\p{L}\p{N}]/u.test(written(e))
            ? written(e)
            : label || written(e),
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
    return list;
  };
  const seen: Seen & { failed: boolean } = {
    controls: controls(root),
    texts: [],
    hints: [
      ...[...root.querySelectorAll('option,.tag')].map(written),
      ...[...root.querySelectorAll<HTMLInputElement>('[placeholder]')].map((e) => e.placeholder),
    ].filter(Boolean),
    values: [...root.querySelectorAll<HTMLInputElement>('input,textarea,select')]
      .filter((e) => visible(e) && e.type !== 'password')
      .map((e) =>
        e instanceof HTMLSelectElement
          ? [...(e as HTMLSelectElement).selectedOptions].map(written).join(' ')
          : e.type === 'checkbox' || e.type === 'radio'
            ? e.checked
              ? '체크됨'
              : ''
            : e.value
      ),
    failed: problems.some((p) => p.includes('그리지 못함')),
  };
  const after = new Map<string, After>();
  const look = () => {
    const { screen } = at();
    for (const c of controls(modal.hidden ? stage : modal))
      after.set([screen, c.from, c.group, c.name].join('|'), { screen, ...c });
  };
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const e = n.parentElement!;
    if (n.nodeValue!.trim() && visible(e) && !e.closest('button,a,select,textarea,th,style,.tag'))
      seen.texts.push(n.nodeValue!.trim());
  }
  const names = new Set(first.map(name));
  left += Math.max(0, first.length - 40);
  for (let i = 0; i < Math.min(first.length, 40); i++) {
    open();
    const b = buttons()[i];
    if (!b || b.disabled) continue;
    const label = name(b);
    await click(b, label, [i]);
    look();
    // 누른 뒤 새로 나온 버튼(팝업, 다음 단계)도 하나씩 누른다.
    const next = buttons()
      .map((x, at) => ({ at, label: name(x) }))
      .filter((x) => !modal.hidden || !names.has(x.label));
    left += Math.max(0, next.length - 8);
    for (const { at, label: inner } of next.slice(0, 8)) {
      open();
      buttons()[i]?.click();
      await wait();
      const target = buttons()[at];
      if (target && !target.disabled) {
        await click(target, label + ' > ' + inner, [i, at]);
        look();
      }
    }
  }
  // 알림에 적을 만큼만 기다려 본다. 모두 기다리면 버튼이 많은 화면에서 몇 분이 걸린다.
  const rest = [...still].filter(([path]) => !dead.includes(path));
  const room = Math.max(0, 12 - dead.length);
  for (const [path, spots] of rest.slice(0, room)) {
    open();
    for (const spot of spots.slice(0, -1)) {
      buttons()[spot]?.click();
      await wait();
    }
    const b = buttons()[spots.at(-1)!];
    if (b) await click(b, path, spots, true);
  }
  return {
    problems: [...problems],
    seen,
    after: [...after.values()],
    idle: [...idle],
    left,
    more: rest.length > room,
  };
}

/** 브라우저 안에서 도는 검사. 저장하는 버튼마다 칸을 채우고 눌러 공통 자료가 바뀌는지 본다. */
async function trySaving({ id, view }: { id: string; view: string }) {
  const { Demo, problems, at, start, writes } = window as unknown as {
    Demo: {
      go(id: string, ctx: { view: string }): void;
      db: Record<string, Record<string, string>[]>;
      context: object;
    };
    problems: string[];
    at(): { screen: string; view: string };
    writes(): number;
    /** 아무것도 누르기 전의 공통 자료. */
    start: string;
  };
  const stage = document.querySelector<HTMLElement>('#stage')!;
  const modal = document.querySelector<HTMLElement>('#modal')!;
  const toast = document.querySelector<HTMLElement>('#toast')!;
  const wait = (ms = 5) => new Promise((done) => setTimeout(done, ms));
  const root = () => (modal.hidden ? stage : modal);
  const name = (b: HTMLElement) => (b.textContent ?? '').replace(/\s+/g, ' ').trim();
  const buttons = () => [...root().querySelectorAll<HTMLButtonElement>('button')];
  const saves = (b: HTMLElement) => /(저장|등록|수정|추가)(하기)?$/.test(name(b));
  const visible = (e: Element) => e.getClientRects().length > 0;
  type Field = HTMLInputElement | HTMLSelectElement;
  const fields = () =>
    [...root().querySelectorAll<Field>('input,textarea,select')].filter(
      (e) => visible(e) && !e.disabled && !(e as HTMLInputElement).readOnly && e.type !== 'file'
    );
  const db = () => JSON.stringify(Demo.db);
  /** 저장하지 않고 화면에 적어 둔 값까지. 여기도 그대로면 아무 일도 하지 않은 것이다. */
  const kept = () => {
    try {
      return JSON.stringify([at(), Demo.context]);
    } catch {
      return '';
    }
  };
  const open = async () => {
    for (const [table, rows] of Object.entries(
      JSON.parse(start) as Record<string, Record<string, string>[]>
    ))
      Demo.db[table]!.splice(0, Infinity, ...rows);
    toast.hidden = true;
    Demo.go(id, { view });
    await wait();
  };
  /** 하나를 고르면 다른 칸이 열리기도 해서, 새 칸이 없을 때까지 채운다. */
  const fill = async () => {
    const filled = new Set<string>();
    for (let round = 0; round < 3; round++) {
      const due = fields()
        .map((e, i) => ({ i, key: i + e.type + (e.getAttribute('aria-label') ?? e.dataset.from) }))
        .filter((x) => !filled.has(x.key));
      if (!due.length) break;
      for (const { i, key } of due) {
        filled.add(key);
        const e = fields()[i];
        if (!e) continue;
        if (e instanceof HTMLSelectElement) {
          const option = [...e.options].reverse().find((o) => o.value && !o.disabled);
          if (option) e.value = option.value;
        } else if (e.type === 'checkbox' || e.type === 'radio') {
          if (!e.checked) e.click();
          continue;
        } else
          e.value =
            {
              number: String(+(e.min || 0) + 1),
              date: '2031-07-15',
              month: '2031-07',
              time: '11:20',
              'datetime-local': '2031-07-15T11:20',
              email: 'check@example.com',
            }[e.type] ?? '확인용';
        for (const type of ['input', 'change']) e.dispatchEvent(new Event(type, { bubbles: true }));
      }
      await wait();
    }
    return filled.size;
  };
  const unsure: string[] = [];
  const found: string[] = [];
  const reads = new Set<string>();
  await open();
  const targets = buttons().flatMap((b, i) => (visible(b) && saves(b) ? [i] : []));
  if (targets.length > 8)
    unsure.push(`저장하는 버튼이 많아 ${targets.length - 8}개는 해 보지 못함`);
  for (const i of targets.slice(0, 8)) {
    await open();
    const label = name(buttons()[i]!);
    const count = await fill();
    const button = buttons()[i] && saves(buttons()[i]!) ? buttons()[i]! : buttons().find(saves);
    if (!button) continue;
    if (button.disabled) {
      unsure.push(`‘${label}’이(가) 칸을 채워도 눌리지 않아 저장되는지 확인하지 못함`);
      continue;
    }
    // 앱이 파일을 골라 줄 수는 없다.
    const needsFile = !!root().querySelector('[type=file]');
    const before = {
      db: db(),
      kept: kept(),
      at: JSON.stringify(at()),
      html: root().innerHTML,
      modal: !modal.hidden,
      writes: writes(),
    };
    problems.length = 0;
    toast.hidden = true;
    button.click();
    await wait(30);
    const quiet = () =>
      !problems.length &&
      toast.hidden &&
      writes() === before.writes &&
      before.modal === !modal.hidden &&
      root().innerHTML === before.html &&
      kept() === before.kept;
    // 조금 뒤에 저장되는 화면일 수 있다.
    for (let t = 0; t < 8 && quiet(); t++) await wait(50);
    // 값이 있는지 먼저 보고 읽는 코드도 여기 걸린다. 읽기만 한 것은 고장으로 단정하지 않는다.
    const missing = problems.flatMap((p) => /없는 열을 읽음 (\S+)/.exec(p)?.[1] ?? []);
    const errors = problems.filter((p) => !p.includes('없는 열을 읽음'));
    for (const x of missing) reads.add(x);
    if (errors.length) {
      found.push(...errors.map((p) => p + ' [칸을 채우고 ' + label + ']'));
      continue;
    }
    // 있던 값과 같은 값을 저장해도 저장한 것이다.
    if (db() !== before.db || writes() !== before.writes) continue;
    const asks = !modal.hidden && !fields().length && root().innerHTML !== before.html;
    // 한 번 더 묻는 창이면 답까지 눌러 본다.
    for (let k = 0; asks && k < 3 && !modal.hidden && db() === before.db; k++) {
      buttons()[k]?.click();
      await wait(30);
    }
    if (db() !== before.db) continue;
    const said = toast.hidden ? '' : name(toast);
    if (said.startsWith('자료에 동작이 없습니다')) continue;
    if (said) unsure.push(`‘${label}’을(를) 누르면 저장하지 않고 ‘${said}’라고 알림`);
    // 저장이 아니라 등록하는 화면이나 팝업을 여는 버튼이다.
    else if (!before.modal && (!modal.hidden || JSON.stringify(at()) !== before.at)) continue;
    else if (quiet() && count && !needsFile)
      found.push(
        `${id}: ‘${label}’ 칸을 모두 채우고 눌러도 아무 반응이 없음. 저장되게 하고, 자료가 막으라고 한 경우면 막은 까닭을 보여야 함 (${view})`
      );
    // 추가·수정과 팝업 밖의 등록은 저장하기 전의 입력만 바꾸는 일이 많다.
    else if (/저장(하기)?$/.test(label) || (before.modal && /등록(하기)?$/.test(label)))
      unsure.push(`‘${label}’을(를) 눌러도 공통 자료가 바뀌지 않아 저장되는지 확인하지 못함`);
  }
  if (reads.size)
    unsure.push('저장할 때 공통 자료에 없는 열을 읽음 — ' + [...reads].slice(0, 12).join(', '));
  await open();
  problems.length = 0;
  return { problems: found, unsure };
}
