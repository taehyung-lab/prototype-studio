import type { Box, PictureTable, ViewPicture } from './drawn-view';
import type { Item } from './source';

/** 지금 화면에 보일 표. drawn은 시안에 그려진 행마다의 자료 번호다. */
export type ShownTable = {
  rows: { id: string; cells: Record<string, string>; picked?: boolean }[];
  drawn: string[];
  /** 자료에 있지만 시안에 없던 열. */
  more: Item[];
  /** 누르면 다른 일이 생기는 열. */
  goes: string[];
};
type Look = {
  view: string;
  picture: ViewPicture;
  /** 이 화면에 있어야 하는 항목. 여기에 없는데 그림에 있으면 덮는다. */
  items: Map<string, Item>;
  /** 지금 보일 글자와 값. 그림에 적힌 것과 다르면 덮어 그린다. */
  now(x: Item): { text: string; value: string; on: boolean };
  hinted: Set<string>;
  tall: Set<string>;
  options(x: Item, now: string): string[];
  mark(x: Item): string;
  face(name: string): string;
  pressed: string;
  table(t: PictureTable): ShownTable;
  folded(bar: ViewPicture['bars'][number]): boolean;
  /** 저장할 값을 적는 칸. 더한 항목은 이 아래에 둔다. */
  fields: string[];
  /** 그림에 없는 항목. */
  added: string;
  /** 왼쪽 메뉴에서 갈 수 있는 화면. */
  menu: { box: Box; to: string; name: string }[];
};

/**
 * 시안 그림을 그대로 깔고 그 위에 실제 칸과 버튼을 얹는다. 시안과 같은 것은 투명하게 두고, 달라진 것만 그 자리를 덮어 그린다.
 * 그림은 가로 띠로 나눠 쌓으므로 행이나 칸이 늘면 아래가 밀려 내려간다.
 * 시연 문서 안에서 돌고 함수의 글자가 그대로 들어가므로 바깥의 것을 쓰지 않는다.
 */
export function picturePainter(esc: (value: unknown) => string, page: Document) {
  type Ink = { bg: string; fg: string };
  const papers = new Map<string, CanvasRenderingContext2D | 'loading'>();
  const inks = new Map<string, Ink>();
  /** 그림을 화면에 깔 준비를 하고, 색을 읽을 수 있게 되면 again을 부른다. */
  const prepare = (view: string, picture: ViewPicture, sources: string[], again: () => void) => {
    if (papers.has(view)) return;
    papers.set(view, 'loading');
    const style = page.createElement('style');
    style.textContent = sources
      .map((src, i) => `.pic-${view}-${i}{background-image:url("${src}")}`)
      .join('');
    page.head.append(style);
    if (!sources.some((src) => src.length > 40)) return;
    const height = picture.pieces.reduce((a, b) => a + b, 0);
    const canvas = Object.assign(page.createElement('canvas'), {
      width: Math.round(picture.width),
      height: Math.round(height),
    });
    const paper = canvas.getContext('2d', { willReadFrequently: true })!;
    void Promise.all(
      sources.map(async (src) => {
        const image = new Image();
        image.src = src;
        await image.decode();
        return image;
      })
    ).then((images) => {
      let top = 0;
      images.forEach((image, i) => {
        paper.drawImage(image, 0, top, picture.width, picture.pieces[i]!);
        top += picture.pieces[i]!;
      });
      papers.set(view, paper);
      again();
    });
  };
  /** 그 자리의 바탕색(가장 많은 색)과 글자색(바탕에서 가장 먼 색). */
  const ink = (view: string, [x, y, w, h]: Box): Ink => {
    const paper = papers.get(view);
    if (!paper || paper === 'loading') return { bg: '#fff', fg: '#222' };
    const key = [view, x, y, w, h].map(String).join();
    const known = inks.get(key);
    if (known) return known;
    const { data } = paper.getImageData(
      Math.max(0, Math.round(x)),
      Math.max(0, Math.round(y)),
      Math.max(1, Math.round(w)),
      Math.max(1, Math.round(h))
    );
    const counts = new Map<number, { count: number; at: number }>();
    for (let i = 0; i < data.length; i += 4) {
      const color = ((data[i]! >> 3) << 10) | ((data[i + 1]! >> 3) << 5) | (data[i + 2]! >> 3);
      const seen = counts.get(color);
      if (seen) seen.count++;
      else counts.set(color, { count: 1, at: i });
    }
    const at = [...counts.values()].reduce((a, b) => (b.count > a.count ? b : a)).at;
    const base = [data[at]!, data[at + 1]!, data[at + 2]!];
    let far = -1;
    let fg = base;
    for (const { at: i } of counts.values()) {
      const color = [data[i]!, data[i + 1]!, data[i + 2]!];
      const distance = color.reduce((sum, n, k) => sum + Math.abs(n - base[k]!), 0);
      if (distance > far) [far, fg] = [distance, color];
    }
    const found = {
      bg: `rgb(${base.join()})`,
      // 글자가 없는 빈칸이면 바탕의 밝기로 읽히는 색을 고른다.
      fg: far > 120 ? `rgb(${fg.join()})` : base[0]! + base[1]! + base[2]! > 380 ? '#222' : '#fff',
    };
    inks.set(key, found);
    return found;
  };
  /** 요청이 말한 모양의 색. 나머지는 그림의 색을 따른다. */
  const lookInks: Record<string, string> = {
    '진한 버튼': '--bg:#2b2b2b;--fg:#fff;',
    '테두리 버튼': '--bg:#e9e9e9;--fg:#222;box-shadow:inset 0 0 0 1px #999;',
    흐림: '--bg:#fff;--fg:#888;',
  };
  const size = (height: number) => Math.max(9, Math.min(34, Math.round(height * 0.75)));
  const ruler = page.createElement('canvas').getContext('2d')!;
  /** 그림에 적힌 글자의 폭으로 구한 글자 크기. 인식한 높이는 받침이나 숫자에 따라 달라 폭이 더 정확하다. */
  const sizeOf = (text: string, [, , w, h]: Box) => {
    const lines = text.split('\n');
    ruler.font = "100px system-ui,'Apple SD Gothic Neo','Malgun Gothic',sans-serif";
    const wide = Math.max(...lines.map((line) => ruler.measureText(line).width));
    const high = h / lines.length;
    const found = wide ? (w * 100) / wide : high * 0.75;
    return Math.round(Math.max(9, high * 0.6, Math.min(high * 1.25, found)) * 10) / 10;
  };
  /** 항목을 치운 자리에 칠할 색. 둘레의 네 변에서 가장 많이 나온 바탕색이다. */
  const around = (view: string, [x, y, w, h]: Box) => {
    const sides: Box[] = [
      [x, y - 4, w, 2],
      [x, y + h + 2, w, 2],
      [x - 4, y, 2, h],
      [x + w + 2, y, 2, h],
    ];
    const colors = sides.map((side) => ink(view, side).bg);
    const count = (c: string) => colors.filter((x) => x === c).length;
    return colors.reduce((a, b) => (count(b) > count(a) ? b : a));
  };

  const html = (o: Look) => {
    const { view, picture } = o;
    const height = Math.round(picture.pieces.reduce((a, b) => a + b, 0));
    const changed = new Set(picture.changed);
    const place = ([x, y, w, h]: Box, top: number, left = 0) =>
      `left:${x - left}px;top:${y - top}px;width:${w}px;height:${h}px;`;
    const paints = (box: Box) => {
      const { bg, fg } = ink(view, box);
      return `--bg:${bg};--fg:${fg};`;
    };
    /** 그림의 from부터 to까지. */
    const slice = (from: number, to: number) => {
      let top = 0;
      return picture.pieces
        .map((h, i) => {
          const [a, b] = [Math.max(from, top), Math.min(to, top + h)];
          const part =
            b > a
              ? `<div class="pic pic-${view}-${i}" style="top:${a - from}px;height:${b - a}px;background-size:${picture.width}px ${h}px;background-position:0 ${top - a}px"></div>`
              : '';
          top += h;
          return part;
        })
        .join('');
    };
    /** 그림의 한 자리를 그대로 옮겨 보이는 배경. */
    const piece = (from: Box) => {
      const [x, y] = from.map(Math.round) as Box;
      let top = 0;
      let i = 0;
      while (i < picture.pieces.length - 1 && y >= top + picture.pieces[i]!)
        top += picture.pieces[i++]!;
      return `<span class="pic pic-${view}-${i}" style="background-size:${picture.width}px ${picture.pieces[i]}px;background-position:${-x}px ${top - y}px"></span>`;
    };
    /** 늘어난 자리는 바로 위 한 줄을 아래로 늘려 채운다. 양옆의 메뉴와 테두리가 끊기지 않는다. */
    const stretch = (y: number, from: string) => {
      let top = 0;
      let i = 0;
      while (i < picture.pieces.length - 1 && y >= top + picture.pieces[i]!)
        top += picture.pieces[i++]!;
      return `<div class="pic pic-${view}-${i}" style="top:${from};bottom:0;background-size:${picture.width}px ${picture.pieces[i]! * 400}px;background-position:0 ${(top - Math.floor(y)) * 400 - 100}px"></div>`;
    };

    /** 옮긴 항목의 색은 원래 있던 자리의 그림에서 읽는다. */
    const origin = (id: string) => picture.from?.[id] ?? picture.at[id]!.box;
    /** 표 안의 칸은 그 행을 기준으로 놓는다. over는 그림이 이미 덮여 칸도 다시 그려야 할 때다. */
    const spot = (x: Item, top: number, left = 0, over = false): string => {
      const at = picture.at[x.id]!;
      const { text, value, on } = o.now(x);
      const moved = changed.has(x.id);
      const state = (same: boolean) => (same && !moved && !over ? 'asis' : 'now');
      const words = (box: Box, shown: string, was: string, tag = 'span') =>
        shown || was
          ? `<${tag} class="spot words ${state(shown === was)}" style="${place(box, top)}min-width:${box[2]}px;${paints(box)}font-size:${sizeOf(was || shown, box)}px">${esc(shown)}</${tag}>`
          : '';
      const pressable = x.kind === '버튼' || x.kind === '탭';
      const look = moved ? lookInks[picture.looks?.[x.id] ?? ''] : undefined;
      // 그림 조각은 정수 자리에 두어야 번지지 않는다.
      const box = moved && !look && pressable ? (at.box.map(Math.round) as Box) : at.box;
      const style = place(box, top, left) + (look ?? paints(origin(x.id)));
      const name = moved && at.name ? words(at.name, x.text, x.text) : '';
      if (pressable)
        return `<button type="button" class="spot ${state(true)}${moved && !look ? ' piece' : ''}" style="${style}font-size:${sizeOf(x.text, [0, 0, at.box[2] * 0.7, Math.min(18, at.box[3] * 0.6)])}px;" ${o.mark(x)}${o.pressed === x.id ? ' aria-pressed="true"' : ''}>${moved && !look ? piece(origin(x.id)) + (picture.reworded?.includes(x.id) ? `<b>${o.face(x.text)}</b>` : '') : o.face(x.text)}</button>`;
      if (x.kind === '체크박스' || x.kind === '라디오') {
        const was = /체크됨/.test(x.value);
        return `${name}<label class="spot box ${state(on === was)}" style="${style}"><input type="${x.kind === '라디오' ? 'radio' : 'checkbox'}" name="${esc(view + (x.kind === '라디오' ? '' : x.id))}" data-was="${was ? 1 : ''}" ${o.mark(x)}${on ? ' checked' : ''}></label>`;
      }
      if (x.kind === '입력칸' || x.kind === '선택상자') {
        const hint = o.hinted.has(x.id);
        const was = hint ? '' : x.value;
        // 이름만 고친 칸은 칸의 모양을 그대로 둔다.
        const redrawn = !!picture.revalued?.includes(x.id) || !!picture.from?.[x.id];
        const font = `font-size:${size(at.value?.[3] ?? 18)}px;padding-left:${Math.max(4, (at.value?.[0] ?? at.box[0] + 8) - at.box[0] - 2)}px;`;
        const common = `class="spot ${value === was && !over && !redrawn ? 'asis' : 'now'}" style="${style}${font}" data-was="${esc(was)}" ${o.mark(x)}`;
        if (x.kind === '선택상자')
          return `${name}<select ${common}>${o
            .options(x, value)
            .map((v) => `<option${v === value ? ' selected' : ''}>${esc(v)}</option>`)
            .join('')}</select>`;
        const about = `${common} placeholder="${esc(hint ? x.value : '')}"`;
        return o.tall.has(x.id)
          ? `${name}<textarea ${about}>${esc(value)}</textarea>`
          : `${name}<input ${about} value="${esc(value)}">`;
      }
      if (at.value) return words(at.box, text, x.text) + words(at.value, value, x.value);
      return words(
        at.box,
        x.text ? text : value,
        x.text || x.value,
        x.kind === '제목' ? 'h3' : 'span'
      );
    };

    const grid = (t: PictureTable, top: number, end: number) => {
      const { rows, drawn, more, goes } = o.table(t);
      const columns = t.columns.filter((c) => o.items.has(c.item));
      const first = t.rows[0]?.top ?? end;
      const heads = [...o.items.values()].filter((x) => {
        const box = picture.at[x.id]?.box;
        return x.kind === '체크박스' && box && inHead(t, box);
      });
      const sides = t.controls.flatMap((c) => c.boxes.flatMap((b) => (b ? [b] : [])));
      sides.push(...heads.map((x) => picture.at[x.id]!.box));
      const left = Math.min(t.columns[0]!.left, ...sides.map((b) => b[0] - 4));
      const right = Math.max(t.columns.at(-1)!.right, ...sides.map((b) => b[0] + b[2] + 4));
      const gone = columns.length < t.columns.length;
      const headChanged = gone || !!more.length || columns.some((c) => changed.has(c.item));
      const same =
        !headChanged &&
        rows.length === drawn.length &&
        rows.every(
          (r, i) =>
            r.id === drawn[i] &&
            columns.every((c) => r.cells[c.item] === (o.items.get(c.item)!.rows?.[i] ?? ''))
        );
      const share = (right - left) / (t.columns.length + more.length);
      const squeeze = more.length ? 1 - (share * more.length) / (right - left) : 1;
      const shape = columns.map((c, i) => {
        const start = i ? c.left : left;
        const stop = i === columns.length - 1 ? right : columns[i + 1]!.left;
        return {
          ...c,
          width: (stop - start) * squeeze,
          style: c.center
            ? 'text-align:center'
            : `padding-left:${(c.pad + c.left - start) * squeeze}px`,
        };
      });
      const high = (i: number) => {
        const row = t.rows[i] ?? t.rows.at(-1);
        return row ? row.bottom - row.top : 34;
      };
      const fonts = columns
        .flatMap((c) => {
          const x = o.items.get(c.item)!;
          return x.text && !changed.has(c.item) ? [sizeOf(x.text, picture.at[c.item]!.box)] : [];
        })
        .sort((a, b) => a - b);
      const font = fonts[fonts.length >> 1] ?? 13;
      const strip: Box = [left, first + 2, Math.max(8, right - left), Math.max(4, high(0) - 6)];
      const head: Box = [left, top + 2, Math.max(8, right - left), Math.max(4, first - top - 4)];
      const control = (r: ShownTable['rows'][number]) =>
        t.controls
          .map((c) => {
            const x = o.items.get(c.item);
            const own = drawn.indexOf(r.id);
            // on이 없으면 행마다 따로 적거나 고르는 칸이다. 새로 생긴 행은 칸이 아니라 값을 보인다.
            if (x && !c.on && x.kind !== '버튼' && x.kind !== '탭')
              return c.boxes[own] ? spot(x, t.rows[own]!.top, left, !same) : '';
            const from = own >= 0 ? own : c.boxes.findIndex(Boolean);
            const box = c.boxes[from];
            if (!x || !box) return '';
            const real: Box = [box[0], box[1] + t.rows[from]!.top, box[2], box[3]];
            const style = `left:${box[0] - left}px;top:${box[1]}px;width:${box[2]}px;height:${box[3]}px;${paints(real)}`;
            const was = !!c.on?.[own];
            return x.kind === '체크박스' || x.kind === '라디오'
              ? `<label class="spot box ${same && !!r.picked === was ? 'asis' : 'now'}" style="${style}"><input type="checkbox" data-was="${same && was ? 1 : ''}" ${o.mark(x)} data-pick="${esc(r.id)}"${r.picked ? ' checked' : ''}></label>`
              : `<button type="button" class="spot ${same && !changed.has(c.item) ? 'asis' : 'now'}" style="${style}" ${o.mark(x)}>${o.face(x.text)}</button>`;
          })
          .join('');
      const cover = same
        ? ''
        : `<div class="cover" style="left:${left}px;top:${first - top}px;width:${right - left}px;height:${end - first}px;background:${ink(view, [left, Math.min(height - 4, end + 2), Math.max(8, right - left), 3]).bg}"></div>`;
      return `${cover}<table class="${same ? 'asis' : 'now'}${headChanged ? ' head' : ''}" style="margin-left:${left}px;margin-top:${t.top - top}px;width:${right - left}px;font-size:${font}px;${paints(strip)}--head:${ink(view, head).bg};--name:${ink(view, head).fg}"><thead><tr style="height:${first - t.top}px">${shape
        .map(
          (c, i) =>
            `<th data-from="${esc(c.item)}" style="width:${c.width}px;${c.style}">${esc(o.items.get(c.item)!.text)}${i ? '' : heads.map((x) => `<label class="spot box asis" style="left:${picture.at[x.id]!.box[0] - left}px;top:${picture.at[x.id]!.box[1] - t.top}px;width:${picture.at[x.id]!.box[2]}px;height:${picture.at[x.id]!.box[3]}px;${paints(picture.at[x.id]!.box)}"><input type="checkbox" data-was="" ${o.mark(x)} data-all></label>`).join('')}</th>`
        )
        .join(
          ''
        )}${more.map((x) => `<th data-from="${esc(x.id)}" style="width:${share}px">${esc(x.text)}</th>`).join('')}</tr></thead><tbody>${rows
        .map(
          (r) =>
            `<tr data-row="${esc(r.id)}" style="height:${high(Math.max(0, drawn.indexOf(r.id)))}px">${[...shape, ...more.map((x) => ({ item: x.id, style: 'text-align:center' }))].map((c, k) => `<td data-column="${esc(c.item)}"${goes.includes(c.item) ? ' class="go"' : ''} style="${c.style}">${esc(r.cells[c.item] ?? '')}${k ? '' : control(r)}</td>`).join('')}</tr>`
        )
        .join('')}</tbody></table>`;
    };
    const inHead = (t: PictureTable, [x, y, w, h]: Box) => {
      const middle = y + h / 2;
      return (
        middle >= t.top - 6 &&
        middle < (t.rows[0]?.top ?? t.top + 30) &&
        x + w / 2 < t.columns[0]!.right
      );
    };

    // 높이가 겹치는 표는 한 띠에 나란히 둔다.
    const bands: { from: number; to: number; tables: PictureTable[] }[] = [];
    for (const t of [...picture.tables].sort((a, b) => a.top - b.top)) {
      const to = t.rows.at(-1)?.bottom ?? t.top + 30;
      const last = bands.at(-1);
      if (last && t.top < last.to) {
        last.to = Math.max(last.to, to);
        last.tables.push(t);
      } else bands.push({ from: Math.max(0, t.top), to, tables: [t] });
    }
    /** 표의 가운데를 자르지 않게 옮긴 자리. */
    const clear = (y: number, up = false) => {
      const band = bands.find((b) => y > b.from && y < b.to);
      return Math.max(0, Math.min(height, band ? (up ? band.from : band.to) : y));
    };
    const drawn = [...o.items.values()].filter((x) => picture.at[x.id]);
    const inTable = new Set(
      picture.tables.flatMap((t) => [
        ...t.columns.map((c) => c.item),
        ...t.controls.map((c) => c.item),
        ...drawn
          .filter((x) => x.kind === '체크박스' && inHead(t, picture.at[x.id]!.box))
          .map((x) => x.id),
      ])
    );
    const loose = drawn.filter((x) => !inTable.has(x.id));
    let gap = -1;
    if (o.added) {
      const bottoms = (picture.below?.length ? picture.below : o.fields).flatMap((id) => {
        const box = picture.at[id]?.box;
        return box ? [box[1] + box[3] + 6] : [];
      });
      gap = bottoms.length ? Math.max(...bottoms) : (bands[0]?.from ?? height);
      // 다른 항목의 가운데를 자르지 않는다. 자리 바로 위의 한 줄을 늘리므로 테두리에서도 떨어진다.
      for (const x of [...loose].sort(
        (a, b) => picture.at[a.id]!.box[1] - picture.at[b.id]!.box[1]
      )) {
        const [, y, , h] = picture.at[x.id]!.box;
        if (y < gap && y + h + 3 > gap) gap = y + h + 3;
      }
      gap = Math.round(clear(gap, true));
      // 표 머리의 색은 열 이름보다 위에서 시작한다. 표 바로 위라면 표에 앞선 항목의 바로 아래에 둔다.
      const next = bands.find((b) => Math.round(b.from) === gap);
      if (next) {
        const [left, right] = [
          Math.min(...next.tables.map((t) => t.columns[0]!.left)),
          Math.max(...next.tables.map((t) => t.columns.at(-1)!.right)),
        ];
        const spots = loose.map((x) => picture.at[x.id]!.box);
        const above = spots.flatMap(([x, y, w, h]) =>
          y + h <= gap && x < right && x + w > left ? [Math.ceil(y + h) + 4] : []
        );
        const whole = (at: number) => !spots.some(([, y, , h]) => y < at && y + h + 3 > at);
        for (let at = Math.max(...above, 0); above.length && at < gap; at++)
          if (whole(at)) gap = at;
      }
    }
    const folds = picture.bars
      .filter(o.folded)
      .map(({ box, until }) => ({ from: clear(Math.round(box[1] + box[3])), to: clear(until) }));
    const cuts = [
      ...new Set(
        [
          0,
          height,
          ...bands.flatMap((b) => [b.from, Math.min(height, b.to)]),
          ...folds.flatMap((f) => [f.from, f.to]),
          ...(gap >= 0 ? [gap] : []),
        ].map(Math.round)
      ),
    ].sort((a, b) => a - b);
    const covers = [
      ...picture.covers,
      ...Object.keys(picture.at).flatMap((id) => {
        const { box, value, name } = picture.at[id]!;
        const table = picture.tables.some((t) => t.columns.some((c) => c.item === id));
        return o.items.has(id) || table
          ? []
          : [box, ...(value ? [value] : []), ...(name ? [name] : [])];
      }),
    ];
    const extra = (y: number) => {
      // 적는 칸이 있으면 그 칸들의 폭에 맞춘다. 창이 작아도 밖으로 나가지 않는다.
      const near = o.fields.flatMap((id) => picture.at[id]?.box ?? []).length
        ? o.fields.flatMap((id) => (picture.at[id] ? [picture.at[id]!.box] : []))
        : loose.map((x) => picture.at[x.id]!.box);
      const left = near.length ? Math.min(...near.map((b) => b[0])) : 20;
      const right = near.length ? Math.max(...near.map((b) => b[0] + b[2])) : picture.width - 20;
      return `<div class="band added">${stretch(Math.max(0, y - 1), '0')}<div class="more" style="margin-left:${left}px;width:${Math.max(200, right - left)}px;${paints([left, Math.max(0, y - 5), right - left, 4])}">${o.added}</div></div>`;
    };
    let sheet = '';
    for (const [i, from] of cuts.entries()) {
      if (gap === from) sheet += extra(from);
      const to = cuts[i + 1];
      if (to === undefined || folds.some((f) => from >= f.from && to <= f.to)) continue;
      const here = ([, y, , h]: Box) => {
        const middle = Math.min(height - 1, y + h / 2);
        return middle >= from && middle < to;
      };
      const band = bands.find((b) => b.from === from);
      sheet += `<div class="band" style="min-height:${to - from}px">${slice(from, to)}${band ? stretch(to - 2, to - from + 'px') : ''}${covers
        .filter(here)
        .map(
          (b) => `<div class="cover" style="${place(b, from)}background:${around(view, b)}"></div>`
        )
        .join('')}${band ? band.tables.map((t) => grid(t, from, to)).join('') : ''}${o.menu
        .filter((m) => here(m.box))
        .map(
          (m) =>
            `<div class="spot" role="link" tabindex="0" data-menu="${esc(m.to)}" aria-label="${esc(m.name)}" style="${place(m.box, from)}"></div>`
        )
        .join('')}${loose
        .filter((x) => here(picture.at[x.id]!.box))
        .map((x) => spot(x, from))
        .join('')}</div>`;
    }
    return `<div class="sheet" data-width="${picture.width}" style="width:${picture.width}px">${sheet}</div>`;
  };
  /** 화면이 시안보다 좁으면 전체를 줄여 보인다. 너무 작아지면 옆으로 밀어 본다. */
  const fit = (root: HTMLElement) => {
    const sheet = root.querySelector<HTMLElement>('.sheet');
    if (!sheet) return;
    const room = page.documentElement.clientWidth - 32;
    // 양쪽 여백의 반 픽셀 때문에 그림이 번지지 않게 짝수 폭에 맞춘다.
    sheet.style.marginLeft =
      Math.max(0, Math.floor((room - Number(sheet.dataset.width)) / 2)) + 'px';
    sheet.style.zoom = String(Math.max(0.6, Math.min(1, room / Number(sheet.dataset.width))));
  };
  addEventListener('resize', () => fit(page.body));
  /** 적거나 고른 값이 시안과 같으면 그림을 보이고, 다르면 그 자리를 덮는다. */
  const refresh = (e: HTMLElement) => {
    const was = e.dataset.was;
    if (was === undefined) return;
    const input = e as HTMLInputElement;
    const box = input.matches('[type=checkbox],[type=radio]');
    const same = box ? input.checked === !!was : input.value === was;
    const shown = box ? input.closest('.spot')! : input;
    shown.classList.toggle('asis', same);
    shown.classList.toggle('now', !same);
  };
  return { prepare, html, fit, refresh };
}

export const pictureCss = `.pictured{position:relative}.sheet{position:relative;margin:0 auto;font:12px/1.35 system-ui,'Apple SD Gothic Neo','Malgun Gothic',sans-serif}.band{position:relative;display:grid;align-items:start}.band>.pic{position:absolute;left:0;right:0;background-repeat:no-repeat;pointer-events:none}.band>table{grid-area:1/1;position:relative;border-collapse:collapse;table-layout:fixed;color:transparent}.sheet th,.sheet td{position:relative;padding:0 3px;font-weight:400;text-align:left;white-space:pre-line;overflow-wrap:anywhere;border:0;line-height:1.3}.sheet td .spot,.sheet th .spot{z-index:1}.sheet td:first-child,.sheet th:first-child{z-index:1}.sheet td.go{cursor:pointer}.sheet td.go:hover{box-shadow:inset 0 0 0 9in #2456a612}.sheet table.now td{color:var(--fg);background:var(--bg);border-bottom:1px solid #0002}.sheet table.head th{color:var(--name);background:var(--head)}.sheet .cover{position:absolute}.spot{position:absolute;margin:0;border:0;box-sizing:border-box}.sheet .spot.asis{color:transparent;background:none}.sheet .spot.now{color:var(--fg);background:var(--bg)}.sheet .words{white-space:pre;line-height:1.2;font-weight:400;pointer-events:none}.sheet .words.now{width:auto!important;display:inline-flex;align-items:center}.sheet button.spot{cursor:pointer;padding:0;overflow:hidden;font:12px/1.2 inherit;white-space:nowrap}.sheet button.spot:hover,.sheet [data-menu]:hover{box-shadow:0 0 0 2px #2456a655}.sheet button.spot[aria-pressed=true]{box-shadow:inset 0 0 0 2px #2456a6}.sheet [data-menu]{cursor:pointer}.sheet input.spot,.sheet select.spot,.sheet textarea.spot{appearance:none;font-family:inherit;padding:0 6px;border:2px solid transparent;background-clip:padding-box;border-radius:6px;outline-offset:-2px}.sheet input.spot.asis::placeholder,.sheet textarea.spot.asis::placeholder{color:transparent}.sheet input.spot:focus,.sheet textarea.spot:focus{color:var(--fg);background-color:var(--bg)}.sheet input.spot:focus::placeholder,.sheet .now::placeholder{color:#888}.sheet select.spot.now{background:linear-gradient(var(--bg),var(--bg)) 0 0/calc(100% - 30px) 100% no-repeat padding-box}.sheet select option{color:#222;background:#fff}.sheet .box{z-index:1;cursor:pointer}.sheet .box input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}.sheet .box.now{background:none}.sheet .box.now input{opacity:1;width:min(100%,22px)}.band.added{padding:6px 0}.more{position:relative}.more .painted{background:none;min-height:0;padding:0;color:var(--fg)}.more .painted .row{padding:4px 0}.more .painted .row:has(>div>button){display:flex;flex-wrap:wrap;gap:8px}.more .painted .row:has(>div>button)>div{flex:none}.sheet button.piece{background:none;overflow:visible}.piece .pic{position:absolute;inset:0;background-repeat:no-repeat}.piece b{position:absolute;inset:4px 8px;display:grid;place-items:center;font-weight:400;background:var(--bg);color:var(--fg)}.mbox:has(.pictured){width:auto;padding:0}`;
