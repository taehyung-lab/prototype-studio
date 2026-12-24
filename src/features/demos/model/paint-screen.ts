import type { Demo, Screen, Table } from './demo';
import {
  drawnRows,
  itemText,
  pressable,
  type Action,
  type Holds,
  type Row,
  type ScreenSpec,
  type ViewLayout,
} from './screen-spec';
import type { Box, PictureTable } from './drawn-view';
import { pictureCss, picturePainter, type ShownTable } from './paint-picture';
import { viewItems, viewsOf, type Item } from './source';

/** 한 묶음을 그리는 데 필요한 모든 것. 여기에 없는 것은 화면에 나오지 않는다. */
type Painted = {
  screens: { id: string; from: string[] }[];
  /** 모든 묶음의 시안 → 화면. */
  screenOf: Record<string, string>;
  /** 고른 대상을 이어받는 조회·수정 시안. */
  forms: string[];
  items: Record<string, Item[]>;
  layout: Record<string, ViewLayout>;
  /** 근거로 옮긴 원문은 앱에서만 보므로 넣지 않는다. */
  spec: {
    actions: (Pick<Action, 'items' | 'do' | 'to'> & {
      sets: Pick<Action['sets'][number], 'field' | 'value'>[];
    })[];
    conditions: ScreenSpec['conditions'];
    unique: Pick<ScreenSpec['unique'][number], 'view' | 'fields'>[];
    enter: boolean;
  };
  holds: Holds;
  /** 선택상자 번호 → 시안에 보이거나 글이 적은 선택지. */
  options: Record<string, string[]>;
  /** 시안 → 표마다 시안에 그려진 행의 자료 번호. */
  drawnRows: Record<string, string[][]>;
  /** 시안의 왼쪽 메뉴에서 이름이 같은 화면. */
  menu: Record<string, { box: Box; to: string; name: string }[]>;
};
type Runtime = {
  /** 시안 → 이어진 그림. 비어 있으면 설계서의 배치대로 새로 그린다. */
  pictures: Record<string, string[]>;
  db: Record<string, Row[]>;
  context: Record<string, unknown>;
  screen(id: string, draw: (el: HTMLElement, ctx: Context) => void): void;
  go(id: string, ctx: Record<string, string>): void;
  redraw(): void;
  modal(html: string, f: (box: HTMLElement, close: () => void) => void): void;
  toast(text: string): void;
  unknown(name: string): void;
  missing(names: string[]): void;
  nextId(table: string): string;
  esc(value: unknown): string;
};
type Context = { view: string; row?: string; back?: string };
type Term = { field: string; text: string };
/** 화면을 옮겨도 남는 것. 뒤로 왔을 때 되살리도록 글자로 적을 수 있는 값만 둔다. */
type Kept = {
  /** 항목 번호 → 적거나 고른 값. */
  typed: Record<string, string | boolean>;
  terms: Term[];
  since: string;
  chip: string;
  found?: { terms: Term[]; same: Term[]; since: string; until: string; by: string };
  picked: Record<string, boolean>;
  down: boolean;
};

/**
 * 설계서대로 그리고 움직이는 코드. 시연 문서 안에서 돌고, 업무의 이름은 하나도 알지 못한다.
 * 함수의 글자가 문서에 그대로 들어가므로 바깥의 것을 쓰지 않는다.
 */
function painter(
  Demo: Runtime,
  text: ReturnType<typeof itemText>,
  sheets: ReturnType<typeof picturePainter>,
  P: Painted
) {
  const { nameOf, split, alias } = text;
  const { esc } = Demo;
  const all = new Map(
    Object.values(P.items)
      .flat()
      .map((x) => [x.id, x])
  );
  const does = new Map(P.spec.actions.flatMap((a) => a.items.map((id) => [id, a] as const)));
  /** 시안을 읽은 말은 '위쪽 화살표'와 '위쪽 꺾쇠'처럼 달라서 낱말로 찾는다. 없는 모양은 읽은 말 그대로 보인다. */
  const shapes: [RegExp, string][] = [
    [/그래프|막대/, ''],
    [/^위.*(화살표|꺾쇠)/, '⌃'],
    [/^아래.*(화살표|꺾쇠)/, '⌄'],
    [/^왼.*(화살표|꺾쇠)|뒤로가기/, '←'],
    [/^오른.*(화살표|꺾쇠)/, '→'],
    [/[×X]$|닫기/, '✕'],
    [/종$/, '♤'],
    [/달력/, '▦'],
    [/돋보기/, '⌕'],
    [/^시계/, '◷'],
    [/새로고침/, '⟳'],
    [/최대화|전체 ?화면/, '⤢'],
    [/최소화/, '⤡'],
    [/톱니바퀴|설정/, '⚙'],
    [/다운로드|내려받기/, '⤓'],
    [/더하기/, '＋'],
    [/더보기|점 세 개/, '⋮'],
    [/물음표/, '?'],
    [/^정보/, 'ⓘ'],
    [/^체크$/, '✓'],
  ];
  const face = (name: string) => {
    const shape = /^\[(.*)\]$/.exec(name.trim())?.[1];
    return esc(shape ? shapes.find(([word]) => word.test(shape))?.[1] || shape : name);
  };
  /** 접어 둔 자리. 화면을 다시 열면 시안처럼 펼친다. */
  const folds = new WeakMap<Context, Set<string>>();
  type Doing = Painted['spec']['actions'][number];
  const listsOf = (view: string) => P.holds.lists.filter((l) => l.view === view);
  const keptOf = (view: string) =>
    (Demo.context[view] ??= {
      typed: {},
      terms: [],
      since: '',
      chip: '',
      picked: {},
      down: false,
    }) as Kept;

  function paint(root: HTMLElement, ctx: Context, close?: () => void) {
    const { view } = ctx;
    const kept = keptOf(view);
    const folded = folds.get(ctx) ?? new Set<string>();
    folds.set(ctx, folded);
    const items = P.items[view] ?? [];
    const conditions = P.spec.conditions.filter((c) => c.view === view);
    const lists = listsOf(view);
    const main = lists[0];
    const form = P.holds.forms.find((f) => f.view === view);
    const of = form?.of;
    const adding = form?.mode === '등록';
    /** 목록에서 고른 대상. 바로 연 시안이면 없고, 시안에 그려진 값을 그대로 보인다. */
    const chosen =
      ctx.row && of && !adding ? Demo.db[of]?.find((r) => r.id === ctx.row) : undefined;
    const drawnHere = of
      ? Demo.db[of]?.find((r) => (r.drawn ?? '').split(' ').includes(view))
      : undefined;
    /** 다음 화면에 들고 갈 행. 바로 연 시안이면 목록에서 같은 것으로 확인된 행이다. */
    const carried = ctx.row ?? (drawnHere?.at!.endsWith('상세') ? undefined : drawnHere?.id);
    /** 이름이 없는 칸의 값은 항목의 번호로 둔다. */
    const keyOf = (x: Item) => nameOf(x.text) || x.id;
    const typed = (x: Item, hint: boolean) =>
      String(kept.typed[x.id] ?? (chosen ? (chosen[keyOf(x)] ?? '') : hint ? '' : x.value));

    const hinted = new Set(
      P.layout[view]?.lines.flatMap((l) => l.cells.flatMap((c) => (c.hint ? [c.item] : [])))
    );
    const rowsIn = (list: Holds['lists'][number]) =>
      (Demo.db[list.of] ?? []).filter((r) => r.at === view || r.at === '저장');
    const visible = (list: Holds['lists'][number]) => {
      let rows = rowsIn(list);
      const { found } = kept;
      if (list !== main) return rows;
      if (found) {
        const has = (r: Row, { field, text }: Term) =>
          text
            .split(';')
            .map((t) => t.trim().toLowerCase())
            .filter(Boolean)
            .some((t) => (r[field] ?? '').toLowerCase().includes(t));
        rows = rows.filter(
          (r) =>
            found.terms.every((t) => has(r, t)) &&
            found.same.every((t) => !(t.field in r) || r[t.field] === t.text) &&
            (!found.by || !found.since || (r[found.by] ?? '').slice(0, 10) >= found.since) &&
            (!found.by || !found.until || (r[found.by] ?? '').slice(0, 10) <= found.until)
        );
      }
      const by = conditions.find((c) => c.kind === '정렬 기준');
      const key = by && nameOf(String(kept.typed[by.items[0]!] ?? all.get(by.items[0]!)!.value));
      if (!kept.down || !key || !rows.some((r) => key in r)) return rows;
      return [...rows].sort((a, b) => (a[key] ?? '').localeCompare(b[key] ?? '', 'ko'));
    };
    const sheet = pictured(view);
    const listIn = (t: PictureTable) =>
      lists.find((l) => t.columns.some((c) => l.items.includes(c.item)));
    /** 표에 그려진 행마다의 자료 번호. 자료가 아닌 행은 '빈'으로 시작하는 번호다. */
    const drawnOf = (t: PictureTable) => {
      const k = sheet!.tables.indexOf(t);
      const ids = listIn(t) ? (P.drawnRows[view]?.[k] ?? []) : [];
      return t.rows.map((_, i) => ids[i] || `빈${k}-${i}`);
    };
    /** 표의 한 행에 있는 적는 칸. */
    const fieldsIn = (t: PictureTable, row: number) =>
      t.controls.flatMap((c) => {
        const x = all.get(c.item);
        return x && c.boxes[row] && (x.kind === '입력칸' || x.kind === '선택상자') ? [x] : [];
      });
    /** 누른 행에 적는 칸이 있으면 그 칸들과, 그 표가 무엇의 목록인지. */
    const lineOf = (row = '') => {
      for (const t of sheet?.tables ?? []) {
        const fields = fieldsIn(t, drawnOf(t).indexOf(row));
        if (fields.length) return { fields, of: listIn(t)?.of };
      }
      return undefined;
    };
    /** 시안에 체크되어 그려진 행은 고른 것으로 시작한다. */
    const drawnPicks = new Set(
      (sheet?.tables ?? []).flatMap((t) =>
        drawnOf(t).filter((_, i) => t.controls.some((c) => c.on?.[i]))
      )
    );
    const isPicked = (id: string) => kept.picked[id] ?? drawnPicks.has(id);
    const cell = (r: Row, x: Item) => {
      const name = nameOf(x.text);
      if (x.id in r && r[x.id]) return r[x.id];
      if (!name) return '';
      if (r[name]) return r[name];
      // 새로 저장한 행은 시안의 칸과 같은 모양으로 적는다.
      const sample = (x.rows ?? []).find((t) => Object.keys(split(x.text, t)).length) ?? '';
      const parts = Object.keys(split(x.text, sample));
      if (!parts.some((p) => r[p])) return '';
      return sample.includes('\n')
        ? parts.map((p) => `${p} : ${r[p] ?? ''}`).join('\n')
        : parts.map((p) => r[p] ?? '').join(' / ');
    };

    /** 시안의 '총 3건'처럼 그려진 행의 수를 적은 글은 지금 보이는 행의 수로 바꾼다. */
    const counted = (x: Item, shown: string) => {
      const count = shown.match(/\d[\d,]*/g) ?? [];
      const was = main ? all.get(main.items[0]!)?.rows?.length : undefined;
      return x.sample && main && count.length === 1 && Number(count[0]) === was
        ? shown.replace(count[0]!, String(visible(main).length))
        : shown;
    };
    /** 이름이 없는 칸은 바로 앞 칸의 이름으로 부른다. 화면을 읽어 주는 도구와 검사가 찾을 수 있다. */
    const called = (x: Item) =>
      x.text || items.slice(0, items.indexOf(x)).findLast((y) => y.text)?.text || x.kind;
    const mark = (x: Item) => `data-from="${esc(x.id)}" aria-label="${esc(called(x))}"`;
    const optionsFor = (x: Item, now: string) => [
      ...new Set([x.value, now, ...(P.options[x.id] ?? [])]),
    ];
    const looks: Record<string, string> = {
      '진한 버튼': 'dark',
      '테두리 버튼': 'line',
      흐림: 'dim',
      꺼짐: 'off',
      켜짐: 'on',
    };
    /** 앞의 선택상자와 이름이 같은 입력칸이나 처음 글자가 곧 이름인 칸은 이름을 되풀이하지 않는다. */
    const labelled = (x: Item, field: string) => {
      const twin = items
        .slice(0, items.indexOf(x))
        .some(
          (y) => y.kind === '선택상자' && x.kind === '입력칸' && nameOf(y.text) === nameOf(x.text)
        );
      return nameOf(x.text) && nameOf(x.text) !== nameOf(x.value) && !twin
        ? `<label class="field"><b>${esc(x.text)}</b>${field}</label>`
        : field;
    };
    const one = ({ item, look, hint, tall }: ViewLayout['lines'][number]['cells'][number]) => {
      const x = all.get(item)!;
      const cls = looks[look] ?? '';
      if (x.kind === '버튼')
        return `<button type="button" class="${cls || 'text'}" ${mark(x)}${kept.chip === x.id ? ' aria-pressed="true"' : ''}>${face(x.text)}</button>${x.value ? `<small>${esc(x.value)}</small>` : ''}`;
      if (x.kind === '탭')
        return `<button type="button" class="tab ${cls}" ${mark(x)}>${face(x.text)}</button>`;
      if (x.kind === '제목') return `<h3 class="${cls}">${face(x.text)}</h3>`;
      if (x.kind === '표의 열') return '';
      if (x.kind === '선택상자') {
        const now = typed(x, false) || x.value;
        return labelled(
          x,
          `<select ${mark(x)}>${optionsFor(x, now)
            .map((o) => `<option${o === now ? ' selected' : ''}>${esc(o)}</option>`)
            .join('')}</select>`
        );
      }
      if (x.kind === '체크박스' || x.kind === '라디오') {
        const on = kept.typed[x.id] ?? /체크됨|선택됨|켜짐/.test(x.value);
        return `<label class="check"><input type="${x.kind === '라디오' ? 'radio' : 'checkbox'}" name="${esc(view + (x.kind === '라디오' ? '' : x.id))}" ${mark(x)}${on ? ' checked' : ''}>${/^\[/.test(x.text) ? '' : esc(x.text)}</label>`;
      }
      if (x.kind === '입력칸') {
        const value = esc(typed(x, hint));
        const about = `${mark(x)} placeholder="${esc(hint ? x.value : '')}"`;
        return labelled(
          x,
          tall ? `<textarea ${about}>${value}</textarea>` : `<input ${about} value="${value}">`
        );
      }
      const { text, value } = said(x);
      return x.value
        ? `<div class="pair"><b>${esc(x.text)}</b><span>${esc(value)}</span></div>`
        : `<p class="${cls}">${esc(text)}</p>`;
    };
    /** 읽는 글이 지금 보일 글자. 고른 대상이 있으면 그 대상의 값이다. */
    const said = (x: Item) => ({
      text: x.value ? x.text : counted(x, x.text),
      value: chosen && x.value ? (chosen[keyOf(x)] ?? '') : counted(x, x.value),
    });
    const table = (line: ViewLayout['lines'][number]) => {
      const columns = line.cells.map((c) => all.get(c.item)!).filter((x) => x.kind === '표의 열');
      const listOf = (x: Item) => lists.find((l) => l.items.includes(x.id));
      // 나란히 그려진 표는 행이 서로 다르므로 목록마다 나눈다. 목록이 정해지지 않은 열은 앞 열의 표에 둔다.
      const parts: Item[][] = [];
      for (const x of columns) {
        const before = parts.at(-1)?.map(listOf).find(Boolean);
        if (!parts.length || (before && listOf(x) && listOf(x) !== before)) parts.push([x]);
        else parts.at(-1)!.push(x);
      }
      // 첫 열보다 왼쪽에 있는 체크박스만 행을 고르는 칸이다. 나머지는 표 안에 적힌 항목이므로 버리지 않는다.
      const edge = line.cells.find((c) => {
        const x = all.get(c.item)!;
        return x.kind === '표의 열' && nameOf(x.text);
      })?.x;
      const picks = line.cells.filter(
        (c) => all.get(c.item)!.kind === '체크박스' && c.x < (edge ?? 0)
      );
      const first = parts[0]?.map(listOf).find(Boolean);
      const drawn = picks.slice(0, 1 + (first ? Math.max(1, rowsIn(first).length) : 0));
      const boxes = drawn.map((c) => all.get(c.item)!);
      const rest = line.cells.filter(
        (c) => all.get(c.item)!.kind !== '표의 열' && !drawn.includes(c)
      );
      return `<div class="tables">${parts.map((part, i) => grid(part, i ? [] : boxes)).join('')}</div>${rest.length ? `<div class="loose">${rest.map(one).join('')}</div>` : ''}`;
    };
    const grid = (columns: Item[], [head, ...bodies]: Item[]) => {
      const list = lists.find((l) => columns.some((x) => l.items.includes(x.id)));
      const rows = list ? visible(list) : [];
      const bodyOf = (i: number) => bodies[i] ?? bodies.at(-1) ?? head;
      const pick = (x: Item, more: string) => `<td><input type="checkbox" ${mark(x)} ${more}></td>`;
      return `<div class="table"><table><thead><tr>${head ? pick(head, 'data-all') : ''}${columns.map((x) => `<th data-from="${esc(x.id)}">${esc(x.text)}</th>`).join('')}</tr></thead><tbody>${rows
        .map(
          (r, i) =>
            `<tr data-row="${esc(r.id)}">${head ? pick(bodyOf(i)!, `data-pick="${esc(r.id)}"${kept.picked[r.id!] ? ' checked' : ''}`) : ''}${columns.map((x) => `<td data-column="${esc(x.id)}"${does.has(x.id) ? ' class="go"' : ''}>${esc(cell(r, x))}</td>`).join('')}</tr>`
        )
        .join('')}</tbody></table></div>`;
    };

    let fold = '';
    let html = '';
    const floating: string[] = [];
    for (const line of P.layout[view]?.lines ?? []) {
      const folder = line.cells.find((c) => does.get(c.item)?.do === '접고 펴기')?.item ?? '';
      if (line.box === '제목띠') fold = folder;
      else if (line.box === '바닥띠') fold = '';
      else if (fold && folded.has(fold)) continue;
      if (line.table) {
        html += table(line);
        continue;
      }
      let end = 0;
      const cells = [...line.cells].sort((a, b) => a.x - b.x);
      html += `<div class="row ${{ 머리띠: 'top', 바닥띠: 'foot', 제목띠: 'bar', 본문: '' }[line.box]}">`;
      for (const c of cells) {
        const x = all.get(c.item)!;
        if (/^맨 /.test(does.get(x.id)?.do ?? '')) {
          floating.push(one({ ...c, look: '테두리 버튼' }));
          continue;
        }
        // 누르는 글자와 제목이 옆 칸과 겹치지 않을 만큼은 자리를 준다.
        const need = pressing(x) || x.kind === '제목' ? Math.ceil(x.text.length * 1.1 + 1.5) : 2;
        const from = Math.max(end, Math.min(96, Math.max(0, Math.round(c.x))));
        const wide = Math.max(need, Math.min(100 - from, Math.round(c.w)));
        end = Math.min(100, from + wide);
        html += `<div style="grid-column:${from + 1}/span ${wide}">${one(c)}</div>`;
      }
      html += '</div>';
    }
    const again = () => (close ? paint(root, ctx, close) : Demo.redraw());
    if (sheet) {
      sheets.prepare(view, sheet, Demo.pictures[view]!, () => {
        if (!root.isConnected) return;
        keep();
        again();
      });
      const drawn = new Set(Object.keys(sheet.at));
      const rest = P.layout[view]!.lines.filter(
        (l) => !l.table || !l.cells.some((c) => drawn.has(c.item))
      )
        .map((l) => ({ ...l, cells: l.cells.filter((c) => !drawn.has(c.item)) }))
        .filter((l) => l.cells.length);
      const cells = P.layout[view]!.lines.flatMap((l) => l.cells);
      const tableOf = (t: PictureTable): ShownTable => {
        const columns = t.columns.flatMap((c) => all.get(c.item) ?? []);
        const line = P.layout[view]!.lines.find((l) =>
          l.cells.some((c) => t.columns.some((x) => x.item === c.item))
        );
        const more = (line?.cells ?? []).flatMap((c) => {
          const x = all.get(c.item)!;
          return !drawn.has(x.id) && x.kind === '표의 열' ? [x] : [];
        });
        const list = listIn(t);
        const every = [...columns, ...more];
        const ids = drawnOf(t);
        const rows = (list ? visible(list) : []).map((r) => ({
          id: r.id!,
          picked: isPicked(r.id!),
          cells: Object.fromEntries(every.map((x) => [x.id, cell(r, x) ?? ''])),
        }));
        // 시안에 그려졌지만 자료가 아닌 행: 값을 적는 행과 빈 행. 빈 행은 목록이 시안 그대로일 때만 둔다.
        const known = ids.filter((id) => !id.startsWith('빈'));
        const still = !list || rows.map((r) => r.id).join() === known.join();
        ids.forEach((id, i) => {
          if (known.includes(id) || !(still || fieldsIn(t, i).length)) return;
          rows.splice(Math.min(i, rows.length), 0, {
            id,
            picked: isPicked(id),
            cells: Object.fromEntries(every.map((x) => [x.id, x.rows?.[i] ?? ''])),
          });
        });
        return {
          more,
          goes: every.filter((x) => does.has(x.id)).map((x) => x.id),
          drawn: ids,
          rows,
        };
      };
      const asked = new Set(conditions.flatMap((c) => c.items));
      root.className = 'pictured';
      root.innerHTML = sheets.html({
        view,
        picture: sheet,
        items: new Map(items.map((x) => [x.id, x])),
        now: (x) => ({
          ...(x.kind === '입력칸' || x.kind === '선택상자'
            ? {
                text: x.text,
                value: typed(x, hinted.has(x.id)) || (x.kind === '선택상자' ? x.value : ''),
              }
            : said(x)),
          on: !!(kept.typed[x.id] ?? /체크됨/.test(x.value)),
        }),
        hinted,
        tall: new Set(cells.flatMap((c) => (c.tall ? [c.item] : []))),
        options: optionsFor,
        mark,
        face,
        pressed: kept.chip,
        table: tableOf,
        folded: ({ box: [x, y, w, h] }) =>
          items.some((i) => {
            const at = sheet.at[i.id]?.box;
            return (
              folded.has(i.id) &&
              !!at &&
              at[0] + at[2] / 2 >= x &&
              at[0] + at[2] / 2 <= x + w &&
              at[1] + at[3] / 2 >= y &&
              at[1] + at[3] / 2 <= y + h
            );
          }),
        fields: items
          .filter((x) => (x.kind === '입력칸' || x.kind === '선택상자') && !asked.has(x.id))
          .map((x) => x.id),
        added: rest.length
          ? `<div class="painted">${rest.map((l) => (l.table ? table(l) : `<div class="row">${l.cells.map((c) => `<div style="grid-column:${c.x + 1}/span ${Math.min(c.w, 99 - c.x)}">${one(c)}</div>`).join('')}</div>`)).join('')}</div>`
          : '',
        menu: P.menu[view] ?? [],
      });
      sheets.fit(root);
    } else {
      root.className = 'painted';
      root.innerHTML = html + `<div class="floating">${floating.join('')}</div>`;
    }

    const keep = () =>
      root
        .querySelectorAll<HTMLInputElement>(
          'input[data-from],select[data-from],textarea[data-from]'
        )
        .forEach((e) => {
          if (e.dataset.pick === undefined && e.dataset.all === undefined)
            kept.typed[e.dataset.from!] = e.matches('[type=checkbox],[type=radio]')
              ? e.checked
              : e.value;
        });
    const go = (to: string | undefined, row?: string) => {
      const next = to || ctx.back;
      if (next && P.screenOf[next])
        Demo.go(P.screenOf[next], {
          view: next,
          back: view, // 한 대상을 다루는 화면에만 고른 행을 들고 간다. 목록이 기억하면 새로 등록할 때 그 행을 고치게 된다.
          ...(row && P.forms.includes(next) && { row }),
        });
      else again();
    };
    const valueOf = (id: string) => String(kept.typed[id] ?? '');
    /** 검색어 한 쌍에서 무엇을 어떤 글자로 찾는지. */
    const termOf = (c: Painted['spec']['conditions'][number]): Term | undefined => {
      const input = c.items.find((id) => all.get(id)!.kind === '입력칸');
      const select = c.items.find((id) => all.get(id)!.kind === '선택상자');
      const typedText = input ? valueOf(input).trim() : '';
      return typedText
        ? { field: nameOf(select ? valueOf(select) : c.field), text: typedText }
        : undefined;
    };
    const words = () =>
      conditions.filter((c) => c.kind === '검색어').flatMap((c) => termOf(c) ?? []);
    /** 목록이 없는 화면에서는 적은 말에 맞는 한 건을 찾아 이 화면에 보인다. */
    const lookup = () => {
      const terms = words();
      if (!of) return Demo.toast('이 화면에는 찾은 것을 보일 자리가 없습니다');
      if (!terms.length) return Demo.toast('찾을 말이 비어 있습니다');
      const found = Demo.db[of]!.filter((r) =>
        terms.every((t) => t.field in r && r[t.field] === t.text)
      );
      // 같은 것이 여러 목록에 그려졌으면 이 화면에 보일 값이 같은지로 하나인지 본다.
      const shown = items.filter((x) => x.kind === '글' && x.value).map((x) => nameOf(x.text));
      const kinds = new Set(found.map((r) => shown.map((name) => r[name] ?? '').join('|')));
      if (kinds.size !== 1)
        return Demo.toast(
          kinds.size
            ? `${kinds.size}건이 맞아 하나로 정하지 못했습니다`
            : '찾은 것이 없습니다: ' + terms.map((t) => t.text).join(', ')
        );
      ctx.row = found[0]!.id!;
      again();
    };
    const search = () => {
      keep();
      if (!main) return lookup();
      const days = conditions.find((c) => c.kind === '기간');
      const by = days?.items.find((id) => all.get(id)!.kind === '선택상자');
      // 적은 날짜가 있으면 그날부터, 둘이면 그 사이다. 없으면 고른 기간 버튼을 쓴다.
      const dates = (days?.items ?? []).flatMap(
        (id) => (all.get(id)!.kind === '입력칸' && valueOf(id).match(/\d{4}-\d\d-\d\d/g)) || []
      );
      const found = {
        terms: [...kept.terms, ...words()],
        // 시안에 골라져 있던 값은 지금 보이는 목록의 조건이므로, 바꿔 고른 것만 거른다.
        same: conditions
          .filter((c) => c.kind === '같은 값')
          .flatMap((c) =>
            c.items
              .filter((id) => valueOf(id) && valueOf(id) !== all.get(id)!.value)
              .map((id) => ({ field: nameOf(c.field), text: valueOf(id) }))
          ),
        since: dates[0] ?? kept.since,
        until: dates[1] ?? '',
        by: nameOf(by ? valueOf(by) : (days?.field ?? '')),
      };
      // 목록에 없는 항목으로는 거를 수 없다. 아무것도 없는 것처럼 보이지 않게 알리고 그 조건은 뺀다.
      const rows = main ? rowsIn(main) : [];
      const there = (field: string) => rows.some((r) => field in r);
      const asks = [...found.terms, ...found.same].map((t) => t.field);
      if (found.since) asks.push(found.by);
      const none = [...new Set(asks)].filter((f) => rows.length && !there(f));
      if (none.length) {
        Demo.toast('이 목록에 없는 항목이라 찾는 데 쓰지 못했습니다: ' + none.join(', '));
        found.terms = found.terms.filter((t) => there(t.field));
        found.same = found.same.filter((t) => there(t.field));
        if (!there(found.by)) found.by = '';
      }
      kept.found = found;
      again();
    };
    const picked = () =>
      [...new Set([...Object.keys(kept.picked), ...drawnPicks])].filter(isPicked);
    const fieldsHere = () => items.filter((x) => x.kind === '입력칸' || x.kind === '선택상자');
    const written = (x: Item) =>
      hinted.has(x.id) && valueOf(x.id) === x.value ? '' : valueOf(x.id);
    /** 이 일로 정해지는 값. 정해 둔 값이 없으면 이 화면에서 고른 값이다. */
    const setting = (a: Doing) =>
      a.sets.map(({ field, value }) => {
        const name = nameOf(field);
        const from =
          items.find((x) => x.id in kept.typed && nameOf(x.text) === name)?.id ??
          conditions.find((c) => c.kind === '바꿀 값')?.items[0];
        const x = from ? all.get(from) : undefined;
        return [name, value || (x ? written(x) : '')] as const;
      });
    const save = (a: Doing, row?: string) => {
      // 표의 한 행에 적고 그 행의 버튼을 누르면 그 행만 그 표의 목록에 더한다.
      const line = lineOf(row);
      const into = line?.of;
      if (line && !into) return Demo.unknown(all.get(a.items[0]!)!.text);
      const of = into ?? form?.of;
      const inTable = new Set(sheet?.tables.flatMap((t) => t.controls.map((c) => c.item)));
      if (!of) return Demo.unknown(all.get(a.items[0]!)!.text);
      // 목록과 함께 있는 화면에서는 찾는 칸을 저장할 값으로 보지 않는다.
      const fields =
        line?.fields ??
        fieldsHere().filter(
          (x) => !inTable.has(x.id) && (!main || !conditions.some((c) => c.items.includes(x.id)))
        );
      if (!fields.length) return Demo.toast('이 화면에는 저장할 값을 적는 칸이 없습니다');
      const empty = fields.filter((x) => x.text.includes('*') && !written(x));
      if (empty.length) return Demo.missing(empty.map((x) => x.text));
      const values = alias(Object.fromEntries(fields.map((x) => [keyOf(x), written(x)])));
      const rows = Demo.db[of]!;
      // 목록에서 고르지 않고 수정 시안을 바로 열었으면 그 시안에 그려진 행을 고친다.
      const target = adding || into ? undefined : (chosen ?? drawnHere);
      for (const u of P.spec.unique) {
        if (P.holds.forms.find((f) => f.view === u.view)?.of !== of) continue;
        const names = u.fields.map(nameOf);
        const twin = rows.some(
          (r) =>
            r !== target &&
            !r.at!.endsWith('상세') &&
            names.every((n) => values[n] && r[n] === values[n])
        );
        if (twin) return Demo.toast('이미 있어 저장하지 않았습니다: ' + names.join(', '));
      }
      for (const [name, value] of setting(a)) if (value) values[name] = value;
      const id = target?.id ?? Demo.nextId(of);
      if (target) Object.assign(target, values);
      else rows.push({ id, at: '저장', ...values });
      kept.typed = {};
      Demo.toast('저장했습니다');
      if (into && !a.to) return again();
      go(a.to, id);
    };
    const remove = (a: Doing, row?: string) => {
      const table = of ?? main?.of;
      const ids = row
        ? [row]
        : chosen
          ? [chosen.id!]
          : of && drawnHere
            ? [drawnHere.id!]
            : picked();
      if (!table || !ids.length) return Demo.toast('선택한 것이 없습니다');
      for (const id of ids) {
        const at = Demo.db[table]!.findIndex((r) => r.id === id);
        if (at >= 0) Demo.db[table]!.splice(at, 1);
      }
      kept.picked = {};
      Demo.toast('삭제했습니다');
      go(a.to);
    };
    const since = (name: string) => {
      const day = new Date();
      const [, n, unit] = /(\d+)\s*(년|개월|주|일)/.exec(name) ?? [];
      if (unit === '년') day.setFullYear(day.getFullYear() - +n!);
      else if (unit === '개월') day.setMonth(day.getMonth() - +n!);
      else if (unit) day.setDate(day.getDate() - +n! * (unit === '주' ? 7 : 1));
      else if (/어제/.test(name)) day.setDate(day.getDate() - 1);
      else if (!/오늘/.test(name)) return '';
      return day.toISOString().slice(0, 10);
    };
    /** row는 표의 행 안에 있는 버튼을 눌렀을 때의 그 행이다. */
    const act = (a: Doing, x: Item, row?: string) => {
      keep();
      switch (a.do) {
        case '정해야 함':
          return Demo.unknown(x.text);
        case '화면 열기':
          return go(a.to, row ?? carried);
        case '닫기':
          kept.typed = {};
          close?.();
          return go(a.to || (P.layout[view]?.popup ? under() : ''), ctx.row);
        case '검색':
          return search();
        case '초기화':
          delete Demo.context[view];
          return again();
        case '검색어 추가': {
          const more = words();
          if (!more.length) return Demo.toast('추가할 검색어가 비어 있습니다');
          kept.terms.push(...more);
          for (const c of conditions)
            for (const id of c.kind === '검색어' ? c.items : [])
              if (all.get(id)!.kind === '입력칸') kept.typed[id] = '';
          Demo.toast('검색어: ' + kept.terms.map((t) => t.text).join(', '));
          return again();
        }
        case '기간 고르기':
          kept.chip = x.id;
          kept.since = since(x.text);
          for (const c of conditions)
            for (const id of c.kind === '기간' ? c.items : [])
              if (['체크박스', '라디오'].includes(all.get(id)!.kind)) kept.typed[id] = false;
          return again();
        case '선택한 행 바꾸기': {
          const ids = row ? [row] : picked();
          if (!ids.length) return Demo.toast('선택한 것이 없습니다');
          const values = setting(a).filter(([, v]) => v);
          if (!values.length) return Demo.unknown(x.text);
          for (const r of Demo.db[main?.of ?? ''] ?? [])
            if (ids.includes(r.id!)) Object.assign(r, Object.fromEntries(values));
          return again();
        }
        case '값 바꾸기': {
          const values = Object.fromEntries(setting(a).filter(([, v]) => v));
          const target = row
            ? Demo.db[main?.of ?? '']?.find((r) => r.id === row)
            : (chosen ?? drawnHere);
          if (!Object.keys(values).length || !target) return Demo.unknown(x.text);
          Object.assign(target, values);
          Demo.toast(
            Object.entries(values)
              .map((v) => v.join(' : '))
              .join(', ')
          );
          return row && !a.to ? again() : go(a.to || view, target.id);
        }
        case '저장':
          return save(a, row);
        case '삭제':
          return remove(a, row);
        case '접고 펴기':
          if (!folded.delete(x.id)) folded.add(x.id);
          return again();
        case '정렬': {
          const by = conditions.find((c) => c.kind === '정렬 기준')?.items[0];
          const key = by ? nameOf(valueOf(by)) : '';
          if (!main || !rowsIn(main).some((r) => key in r)) return Demo.unknown(x.text);
          kept.down = !kept.down;
          return again();
        }
        case '맨 위로':
          return root.scrollIntoView({ block: 'start' });
        case '맨 아래로':
          return root.scrollIntoView({ block: 'end' });
        case '달력 열기': {
          const near = [...items.slice(0, items.indexOf(x))]
            .reverse()
            .find((y) => y.kind === '입력칸');
          const input = [...root.querySelectorAll('input')].find(
            (e) => e.dataset.from === near?.id
          );
          if (!input) return Demo.unknown(x.text);
          input.type = 'date';
          return input.focus();
        }
        case '복사':
          return Demo.toast(`복사했습니다: ${picked().length}건`);
        case '쪽 이동':
          return Demo.toast('시안에 있는 행은 이 쪽이 전부입니다');
        case '파일 올리기':
        case '파일 내려받기':
          return Demo.toast('시연에서는 파일을 다루지 않습니다: ' + x.text);
      }
    };
    /** 창 뒤에 보일 화면. 온 곳이 있으면 그곳, 없으면 같은 메뉴의 첫 화면이다. */
    const under = () => {
      const here = P.screens.find((s) => s.from.includes(view))!.from;
      return [ctx.back, ...here].find((v) => v && P.layout[v] && !P.layout[v].popup) ?? '';
    };
    root.oninput = root.onchange = (e) => sheet && sheets.refresh(e.target as HTMLElement);
    root.onclick = (e) => {
      const at = e.target as HTMLElement;
      const menu = at.closest<HTMLElement>('[data-menu]')?.dataset.menu;
      if (menu) return Demo.go(menu, {});
      const box = at.closest<HTMLInputElement>('[data-all],[data-pick]');
      if (box) {
        if (box.dataset.pick) kept.picked[box.dataset.pick] = box.checked;
        else {
          for (const r of main ? visible(main) : []) kept.picked[r.id!] = box.checked;
          keep();
          again();
        }
        return;
      }
      const id = at.closest<HTMLElement>('button[data-from]')?.dataset.from;
      const cell = at.closest<HTMLElement>('td[data-column]');
      const a = does.get(id ?? cell?.dataset.column ?? '');
      if (!a) return;
      if (id)
        return act(a, all.get(id)!, at.closest<HTMLElement>('tbody tr')?.dataset.row || undefined);
      const row = cell!.closest('tr')!.dataset.row!;
      if (a.do === '화면 열기') {
        keep();
        // 앞에서 다른 행을 열어 적던 값이 남아 보이지 않게 한다.
        delete Demo.context[a.to];
        go(a.to, row);
      } else act(a, all.get(cell!.dataset.column!)!);
    };
    root.onkeydown = (e) => {
      const from = (e.target as HTMLElement).dataset.from ?? '';
      const word = conditions.some((c) => c.kind === '검색어' && c.items.includes(from));
      if (e.key !== 'Enter' || !word || !P.spec.enter) return;
      e.preventDefault();
      search();
    };
  }
  /** 시안 그림을 그대로 쓸 수 있으면 그 자리들. */
  const pictured = (view: string) =>
    Demo.pictures[view]?.length ? P.layout[view]?.picture : undefined;
  const pressing = (x: Item) => x.kind === '버튼' || x.kind === '탭';
  for (const s of P.screens)
    Demo.screen(s.id, (el, ctx) => {
      if (!P.layout[ctx.view]?.popup) return paint(el, ctx);
      const behind = [ctx.back, ...s.from].find((v) => v && P.layout[v] && !P.layout[v].popup);
      const [own, back] = [pictured(ctx.view), behind && pictured(behind)];
      // 뒤 화면까지 함께 그려진 시안은 그림 하나가 화면 전체다.
      if (own && (!back || own.width > back.width * 0.8)) return paint(el, ctx);
      if (behind) paint(el, { view: behind });
      Demo.modal('<div></div>', (box, close) =>
        paint(box.firstElementChild as HTMLElement, ctx, close)
      );
    });
}

/** 시연 문서에 한 번 넣는 그리기 코드. */
export const paintRuntime = `Demo.paint=(()=>{const painter=${painter},text=(${itemText})(),sheets=(${picturePainter})(Demo.esc,document);return P=>painter(Demo,text,sheets,P)})();`;
export const paintCss = `${pictureCss}.painted{background:#fff;font-size:12px;color:#222;min-height:60px;padding-bottom:12px}.painted .row{display:grid;grid-template-columns:repeat(100,minmax(0,1fr));align-items:end;padding:5px 14px;gap:0;margin:0}.painted .row>div{min-width:0}.painted .top,.painted .foot{background:#909094;color:#fff;align-items:center}.painted .top *,.painted .foot *{color:#fff}.painted .foot{font-size:11px;margin-top:24px}.painted .bar{background:#f4f4f5;border:1px solid #ddd;border-radius:6px;margin:8px 14px;padding:4px 0;align-items:center}.painted h3{font-size:14px;margin:4px 0;white-space:nowrap}.painted .bar h3{font-size:12.5px;margin-left:8px}.painted p{margin:4px 0;white-space:pre-line}.painted .field b,.painted .pair b{display:block;font-weight:600;margin-bottom:3px}.painted .pair span{display:block;padding:4px 8px;color:#444;white-space:pre-line;min-height:24px}.painted .top .pair{display:flex;gap:8px;align-items:center;justify-content:flex-end;white-space:nowrap}.painted .top .pair b{margin:0}.painted .top .pair span{padding:0;min-height:0}.painted input:not([type=checkbox],[type=radio]),.painted select,.painted textarea{width:100%;height:34px;border:1px solid #ccc;border-radius:6px;padding:0 10px;background:#fff;color:#222;font:inherit}.painted textarea{height:72px;padding:8px}.painted .check{display:inline-flex;gap:6px;align-items:center;white-space:nowrap}.painted button{height:30px;border-radius:6px;padding:0 4px;font:inherit;border:0;background:none;color:inherit;cursor:pointer;white-space:nowrap;max-width:100%}.painted .dark,.painted .line{padding:0 10px;min-width:min(80px,100%)}.painted .dark{background:#2b2b2b;color:#fff;font-weight:600}.painted .line{border:1px solid #999;background:#e9e9e9}.painted .off{opacity:.45}.painted .dim{color:#888}.painted button[aria-pressed=true]{font-weight:700;text-decoration:underline}.painted .tab{border-bottom:1px solid #ccc;border-radius:0;padding:0 8px}.painted .tab.on{border-bottom:2px solid #222;font-weight:700}.painted .table{padding:4px 14px;overflow:auto}.painted table{width:100%;border-collapse:collapse;font-size:11px}.painted thead{background:#e4e4e6}.painted th,.painted td{padding:7px 6px;border-bottom:1px solid #ddd;text-align:center;white-space:pre-line}.painted td.go{cursor:pointer}.painted tr:has(td.go):hover{background:#f3f6fb}.painted .tables{display:flex;gap:8px}.painted .tables>*{flex:1;min-width:0}.painted small{display:block;color:#666;padding:0 4px}.painted .loose{padding:0 14px}.painted .floating{position:fixed;right:10px;bottom:12px;display:grid;gap:4px;z-index:3}.painted .floating button{background:#fff}.mbox{width:min(1100px,94vw)}.mbox .painted .floating{position:static;display:flex;padding:8px 14px}`;

const cellOf = (item: string, x: number, w: number) =>
  ({ item, x, w, look: '보통', hint: false, tall: false }) as const;
/** 글이 두라고 한 항목과 시안이 없는 화면의 항목을 아래로 차례로 놓는다. 같은 목록의 열은 표 하나다. */
/** 시안이 없는 항목을 놓는 순서. 글에는 자리가 없으므로 적고, 누르고, 결과를 보는 차례로만 둔다. */
const turn: Record<Item['kind'], number> = {
  제목: 0,
  탭: 1,
  입력칸: 2,
  선택상자: 2,
  체크박스: 2,
  라디오: 2,
  버튼: 3,
  '표의 열': 4,
  글: 5,
};
function placeAdded(items: Item[], lists: Holds['lists']): ViewLayout['lines'] {
  const added = [...items].sort((a, b) => turn[a.kind] - turn[b.kind]);
  const lines: ViewLayout['lines'] = [];
  for (const x of added) {
    const last = lines.at(-1);
    const column = x.kind === '표의 열';
    const side = pressable(x) && last && !last.table && last.cells.length < 6;
    const kind = last && added.find((y) => y.id === last.cells[0]!.item)!;
    if (column) {
      const tables = lines.filter((l) => l.table);
      const mine = lists.find((l) => l.items.includes(x.id));
      const table = mine
        ? tables.find((l) => l.cells.some((c) => mine.items.includes(c.item)))
        : // 어느 목록인지 정하지 않은 열은 표가 하나면 그 표에 잇는다.
          tables.length === 1
          ? tables[0]
          : last?.table
            ? last
            : undefined;
      if (table) table.cells.push(cellOf(x.id, 0, 10));
      else lines.push({ box: '본문', table: true, cells: [cellOf(x.id, 0, 10)] });
    } else if (side && kind && pressable(kind))
      last.cells.push(cellOf(x.id, 2 + last.cells.length * 16, 14));
    else
      lines.push({ box: '본문', table: false, cells: [cellOf(x.id, 2, pressable(x) ? 14 : 45)] });
  }
  return lines;
}

/** 설계서가 있는 묶음의 화면 코드와 함께 쓰는 자료. 같은 설계서면 언제나 같은 화면이 나온다. */
export function paintDemo(
  demo: Pick<Demo, 'screens' | 'items' | 'notes'> & {
    layout: Record<string, ViewLayout>;
    holds: Holds;
    specs: Record<string, ScreenSpec>;
  }
): { tables: Table[]; scripts: Record<string, string> } {
  const { nameOf, alias } = itemText();
  const { screens, holds } = demo;
  const views = screens.flatMap(viewsOf);
  const items = Object.fromEntries(views.map((v) => [v, viewItems(demo, v)]));
  const layout = Object.fromEntries(
    views.map((v): [string, ViewLayout] => {
      const here = new Set(items[v]!.map((x) => x.id));
      const drawn = demo.layout[v]?.lines ?? [];
      const placed = new Set(drawn.flatMap((l) => l.cells.map((c) => c.item)));
      const lines = drawn
        .map((l) => ({ ...l, cells: l.cells.filter((c) => here.has(c.item)) }))
        .filter((l) => l.cells.length);
      const foot = lines.findIndex((l) => l.box === '바닥띠');
      const more = items[v]!.filter((x) => !placed.has(x.id));
      // 글이 더한 열은 있는 표에 잇는다. 표가 여럿이면 어느 것인지 알 수 없어 따로 보인다.
      const tables = lines.filter((l) => l.table);
      const columns = tables.length === 1 ? more.filter((x) => x.kind === '표의 열') : [];
      tables[0]?.cells.push(...columns.map((x) => cellOf(x.id, 0, 10)));
      const added = placeAdded(
        more.filter((x) => !columns.includes(x)),
        holds.lists.filter((l) => l.view === v)
      );
      lines.splice(foot < 0 ? lines.length : foot, 0, ...added);
      const { popup = false, picture } = demo.layout[v] ?? {};
      return [v, { popup, lines, ...(picture && { picture }) }];
    })
  );
  const rows = drawnRows(items, layout, holds);
  const hints = new Set(
    Object.values(layout).flatMap((l) =>
      l.lines.flatMap((x) => x.cells.flatMap((c) => (c.hint ? [c.item] : [])))
    )
  );
  const everything = Object.values(items).flat();
  const setNames = Object.values(demo.specs).flatMap((s) =>
    s.actions.flatMap((a) => a.sets.map((x) => nameOf(x.field)))
  );
  const tables = Object.entries(rows).map(([name, list]): Table => {
    const forms = holds.forms
      .filter((f) => f.of === name)
      .flatMap((f) => items[f.view] ?? [])
      .flatMap((x) => Object.keys(alias({ [nameOf(x.text) || x.id]: '' })));
    const columns = [
      ...new Set(['id', 'at', 'drawn', ...list.flatMap(Object.keys), ...forms, ...setNames]),
    ].filter(Boolean);
    return {
      name,
      note: '',
      columns: columns.map((c) => ({ name: c, values: '' })),
      rows: list.map((r) => columns.map((c) => r[c] ?? '')),
    };
  });
  /** 선택지는 같은 이름의 칸이 시안 어디에든 보인 값과 글이 적은 것뿐이다. */
  const optionsOf = (x: Item, { choices }: ScreenSpec) => [
    ...new Set([
      ...everything
        .filter(
          (y) => nameOf(y.text) === nameOf(x.text) && y.kind !== '표의 열' && !hints.has(y.id)
        )
        .map((y) => y.value),
      ...Object.values(rows).flatMap((list) => list.map((r) => r[nameOf(x.text)] ?? '')),
      ...choices
        .filter(
          (c) => nameOf(everything.find((y) => y.id === c.item)?.text ?? '') === nameOf(x.text)
        )
        .flatMap((c) => c.values),
    ]),
  ];
  /** 시안의 표마다 그려진 행의 자료 번호. drawnRows가 빈 행을 빼고 차례로 넣은 순서와 같다. */
  const drawnIn = (view: string) => {
    const used: Record<string, number> = {};
    const mine = holds.lists
      .filter((l) => l.view === view)
      .map((list) => {
        const columns = items[view]!.filter((x) => list.items.includes(x.id));
        const own = (rows[list.of] ?? []).filter((r) => r.at === view);
        const count = Math.max(0, ...columns.map((x) => x.rows?.length ?? 0));
        const ids = Array.from({ length: count }, (_, i) => {
          if (!columns.some((x) => x.rows?.[i])) return '';
          const at = (used[list.of] = (used[list.of] ?? -1) + 1);
          return own[at]?.id ?? '';
        });
        return { list, ids };
      });
    return (layout[view]!.picture?.tables ?? []).map(
      (t) => mine.find(({ list }) => t.columns.some((c) => list.items.includes(c.item)))?.ids ?? []
    );
  };
  const letters = (name: string) => name.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '');
  const productOf = (unit: string) => /^[a-z]+/.exec(unit)![0];
  /** 시안의 왼쪽 메뉴에서 이름이 꼭 하나의 화면과 같은 것만 잇는다. */
  const menuOf = (view: string, unit: string) =>
    (layout[view]!.picture?.menu ?? []).flatMap(({ text, box }) => {
      const near = screens.filter((s) => productOf(s.unit) === productOf(unit));
      const same = (name: (s: Screen) => string) =>
        near.filter((s) => letters(text) && letters(name(s)) === letters(text));
      const found = same((s) => s.title).length ? same((s) => s.title) : same((s) => s.menu);
      const own = new Set(found.map((s) => s.menu)).size === 1 ? found[0] : undefined;
      return own ? [{ box, to: own.id, name: text }] : [];
    });
  const screenOf = Object.fromEntries(screens.flatMap((s) => viewsOf(s).map((v) => [v, s.id])));
  const scripts = Object.fromEntries(
    Object.entries(demo.specs).map(([unit, spec]) => {
      const mine: Screen[] = screens.filter((s) => s.unit === unit);
      const own = mine.flatMap(viewsOf);
      const pick = <T>(from: Record<string, T>) =>
        Object.fromEntries(own.map((v) => [v, from[v]!]));
      const { actions, conditions, unique, enter } = spec;
      const selects = own.flatMap((v) => items[v]!).filter((x) => x.kind === '선택상자');
      const painted: Painted = {
        screens: mine.map((s) => ({ id: s.id, from: viewsOf(s) })),
        screenOf,
        forms: holds.forms.flatMap((f) => (f.mode === '등록' ? [] : [f.view])),
        items: pick(items),
        layout: pick(layout),
        spec: {
          actions: actions.map(({ items, do: doing, to, sets }) => ({
            items,
            do: doing,
            to,
            sets: sets.map(({ field, value }) => ({ field, value })),
          })),
          conditions,
          unique: unique.map(({ view, fields }) => ({ view, fields })),
          enter,
        },
        holds: {
          lists: holds.lists.filter((l) => own.includes(l.view)),
          forms: holds.forms.filter((f) => own.includes(f.view)),
        },
        drawnRows: Object.fromEntries(own.map((v) => [v, drawnIn(v)])),
        menu: Object.fromEntries(own.map((v) => [v, menuOf(v, unit)])),
        options: Object.fromEntries(selects.map((x) => [x.id, optionsOf(x, spec).filter(Boolean)])),
      };
      return [unit, `Demo.paint(${JSON.stringify(painted)});`];
    })
  );
  return { tables, scripts };
}
