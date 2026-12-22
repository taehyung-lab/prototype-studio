import { layoutHtml } from './layout-html';
import type { Version } from './meeting';
import { prototypeHtml } from './prototype';
import type { RequestedItem } from './revision';
import type { Layout, WorkTable } from './ai-schema';
import {
  contextArea,
  describeColumns,
  describeSearch,
  describeUnique,
  partArea,
  searchRows,
  columnAt,
  workLinks,
  type Part,
} from './work-rules';

/**
 * 두 시연 버전을 실제 화면으로 비교한다. 버전 기록, 새 버전을 만들지의 판단, 전달본의 변경내역이 함께 쓴다.
 * AI가 쓴 변경 설명은 보지 않는다. 여기서 찾는 것은 '달라진 곳'이며 업무가 맞게 동작하는지는 알 수 없다.
 */
export type ChangeKind =
  | '표시 문구'
  | '입력 조건'
  | '이동'
  | '상태 변경'
  | '순서'
  | '업무 규칙'
  | '예시 자료'
  | '추가'
  | '삭제';
/** 시연 안의 한 곳. area는 그 버전의 시연에서 위치를 여는 data-area 이름이다. */
export type DemoPlace = { text: string; area?: string; point?: string };
/** 화면은 그대로인데 요소에 연결된 요구사항만 달라진 곳. from과 to는 요구사항 키이고 연결이 없으면 빈 문자열이다. */
export type LinkChange = { screen: string; text: string; area?: string; from: string; to: string };
export type DemoChange = {
  screen: string;
  kinds: ChangeKind[];
  /** 연결된 요구사항 키. 연결이 없으면 빈 문자열이고, 어느 요청의 결과인지 확정할 수 없다. */
  point: string;
  /** 업무 목록의 규칙 한 곳에 요구사항이 여럿 연결되었을 때의 키 전체. */
  points?: string[];
  before?: DemoPlace;
  after?: DemoPlace;
  /** 문구 말고 달라진 값. */
  detail?: string;
};
export type DemoDiff = {
  /** unknown은 화면 구성 방식이 달라 같은 요소를 짝지을 수 없는 경우다. */
  state: 'same' | 'changed' | 'unknown';
  changes: DemoChange[];
  /** 문구와 동작은 그대로이고 모양(CSS, 태그, class)이 달라진 곳이 있는지. */
  style: boolean;
  /** 요구사항 연결이 달라진 곳. 화면이나 동작이 달라진 것이 아니므로 state에는 넣지 않는다. */
  links: LinkChange[];
  /** 화면이 양쪽에서 짝을 찾지 못해 이름 변경인지 새 화면인지 확정할 수 없는지. */
  uncertain: boolean;
  /** 이전 버전에서 위치와 요구사항이 있던 화면. */
  places: { screen: string; point: string; area?: string }[];
};

type Node = {
  id: string;
  tag: string;
  point: string;
  area?: string;
  /** 사람이 읽을 이름. */
  name: string;
  text: string;
  input: string;
  go: string[];
  /** 값에 다른 요소의 id나 상태 이름이 들어 있어 비교할 때 이름을 맞춘다. */
  state: { attr: string; ref: string; value: string }[];
  forId: string;
  style: string;
  points?: string[];
};
type Screen = { key: string; title: string; nodes: Node[] };
type Demo = { engine: string; screens: Screen[]; css: string; layout?: Layout };

const squash = (text: string) => text.replace(/\s+/g, ' ').trim();
const ownText = (el: Element) =>
  squash(Array.from(el.childNodes, (n) => (n.nodeType === 3 ? (n.nodeValue ?? '') : ' ')).join(''));
const inputAttributes =
  'type value min max step required placeholder disabled checked aria-label'.split(' ');
const autoId = /^element-\d+x*$/;

function elementNode(el: HTMLElement, root: Element): Node {
  const holder =
    el.closest<HTMLElement>('[data-area]') ??
    el.querySelector<HTMLElement>('[data-area]') ??
    root.querySelector<HTMLElement>('[data-area]');
  const path: string[] = [];
  for (let at: Element | null = el; at && at !== root; at = at.parentElement)
    path.unshift(
      [at.localName, at.className, at.getAttribute('colspan'), at.getAttribute('rowspan')].join('.')
    );
  const text = ownText(el);
  const { go, if: condition, else: other, set, show, bind } = el.dataset;
  const pair = (attr: string, value?: string) => {
    const [ref = '', ...rest] = (value ?? '').split('=');
    return value ? [{ attr, ref, value: rest.join('=') }] : [];
  };
  return {
    id: autoId.test(el.id) ? '' : el.id,
    tag: el.localName,
    point:
      el.closest<HTMLElement>('[data-point]')?.dataset.point ??
      /^(?:requirement|check)-(R\d+)$/.exec(el.id)?.[1] ??
      '',
    area: holder?.dataset.area,
    name:
      text ||
      el.getAttribute('aria-label') ||
      squash(el.closest('label')?.textContent ?? '') ||
      squash(el.textContent) ||
      el.localName,
    text,
    input: [
      ...inputAttributes.flatMap((name) =>
        el.hasAttribute(name) ? [[name, el.getAttribute(name)].filter(Boolean).join(' ')] : []
      ),
      ...Array.from(el.querySelectorAll(':scope option'), (o) =>
        [squash(o.textContent), o.getAttribute('value'), o.hasAttribute('selected') && '선택']
          .filter(Boolean)
          .join(' ')
      ),
    ].join(', '),
    go: go ? [go, other ?? ''] : [],
    state: [
      ...pair('조건', condition),
      ...pair('설정', set),
      ...pair('표시', show),
      ...pair('값', bind),
    ],
    forId: el.getAttribute('for') ?? '',
    style: path.join('>'),
  };
}
/** 글이 있거나 조작하거나 상태에 따라 보이는 요소, 그리고 비어 있는 끝 요소를 비교한다. */
function screenNodes(root: Element) {
  return Array.from(root.querySelectorAll<HTMLElement>('*'))
    .filter(
      (el) =>
        !el.closest('option') &&
        (el.matches('input,select,textarea,button,output,[data-show]') ||
          !el.childElementCount ||
          ownText(el))
    )
    .map((el) => elementNode(el, root));
}
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

function readDemo(v: Version): Demo {
  if (v.layout) {
    const doc = parse(layoutHtml(v.layout, 'none'));
    const links = workLinks(v.layout);
    // 앱이 그린 검색란과 표는 규칙으로 비교하고(compareWork), 여기서는 그 자리가 어디인지만 본다.
    for (const slot of doc.querySelectorAll<HTMLElement>('.work-part, .work-context'))
      slot.textContent = slot.dataset.area!.split(' · ')[1]!;
    const screens = Array.from(
      doc.querySelectorAll<HTMLElement>('main > [data-screen], main > [data-common]'),
      (section): Screen => {
        const nodes = screenNodes(section).map((node) => {
          const points = links.filter((l) => l.area === node.area).map((l) => l.point);
          return points.length ? { ...node, points } : node;
        });
        if (!section.dataset.screen) return { key: '공통 메뉴', title: '공통 메뉴', nodes };
        const heading = section.querySelector('h1,h2,h3,h4');
        return {
          key: section.dataset.screen!,
          title: squash(heading?.textContent ?? '') || nodes[0]?.name || section.dataset.screen!,
          nodes,
        };
      }
    );
    // 처음 열리는 화면을 비교하므로 공통 메뉴는 화면 뒤에 둔다.
    if (doc.querySelector('main > [data-common]')) screens.push(screens.shift()!);
    return { engine: '자유 레이아웃', screens, css: squash(v.layout.css), layout: v.layout };
  }
  if (v.design)
    return {
      engine: '입력 폼',
      css: v.design.accent,
      screens: v.design.screens.map((screen, i) => ({
        key: String(i + 1),
        title: screen.title,
        nodes: screen.items.map(
          ({ id, type, label, value, required, point }): Node => ({
            id,
            tag: type,
            point: String(point),
            area: id + ' · ' + label,
            name: label,
            text: label.replace(/{{[^}]+}}/g, '{{}}'),
            input: [type === 'button' ? '' : value, required && '필수'].filter(Boolean).join(', '),
            go: type === 'button' ? [value, ''] : [],
            state: Array.from(label.matchAll(/{{([^}]+)}}/g), ([, ref]) => ({
              attr: '값',
              ref: ref!,
              value: '',
            })),
            forId: '',
            style: type,
          })
        ),
      })),
    };
  const main = parse(prototypeHtml(v)).querySelector('main')!;
  const nodes = screenNodes(main);
  // 환불 예시의 '선택 즉시 합계'는 실행 코드에만 있어 버전 값에서 읽는다.
  if (v.kind === 'refund' && v.live)
    nodes
      .find((n) => n.id === 'selection-summary')
      ?.state.push({ attr: '표시', ref: '선택 즉시 합계', value: '' });
  return { engine: v.kind, css: '', screens: [{ key: 'main', title: v.notes.title, nodes }] };
}

/** 앞에서부터 조건이 맞는 것끼리 한 번씩만 짝짓는다. */
function pairUp<T>(
  before: T[],
  after: T[],
  pairs: [T, T][],
  same: (a: T, b: T) => boolean,
  unique = false
) {
  const free = (list: T[], side: 0 | 1) => {
    const taken = new Set(pairs.map((p) => p[side]));
    return list.filter((x) => !taken.has(x));
  };
  const left = free(before, 0);
  let right = free(after, 1);
  for (const a of left) {
    const found = right.filter((b) => same(a, b));
    if (!found.length) continue;
    if (unique && (found.length > 1 || left.filter((x) => same(x, found[0]!)).length > 1)) continue;
    pairs.push([a, found[0]!]);
    right = right.filter((b) => b !== found[0]);
  }
}

/**
 * 내부 이름(id, 상태 이름)을 두 버전에서 맞춘다. 양쪽에 같은 이름이 있으면 그대로 쓰고,
 * 한쪽에만 있으면 그 이름이 가리키는 요소의 설명으로 바꾼다. 그래서 이름만 바뀐 연결은 같고, 끊긴 연결은 다르다.
 */
function aligned(demo: Demo, other: Demo) {
  const nodes = demo.screens.flatMap((s) => s.nodes);
  const others = other.screens.flatMap((s) => s.nodes);
  const describe = (id: string) => {
    const node = nodes.find((n) => n.id === id);
    if (!node) return id;
    if (others.some((n) => n.id === id && n.tag === node.tag)) return '#' + id;
    const alike = nodes.filter((n) => n.tag === node.tag && n.name === node.name);
    return '<' + node.tag + ' ' + node.name + ' ' + alike.indexOf(node) + '>';
  };
  const setters = (list: Node[], ref: string) =>
    list.filter((n) => n.state.some((s) => s.attr === '설정' && s.ref === ref));
  const stateName = (ref: string) =>
    setters(others, ref).length
      ? ref
      : '<' +
        setters(nodes, ref)
          .map((n) => n.name)
          .join() +
        '>';
  return {
    css: demo.css.replace(/#([\w-]+)/g, (raw, id: string) =>
      nodes.some((n) => n.id === id) ? describe(id) : raw
    ),
    state: (n: Node) =>
      n.state
        .map(({ attr, ref, value }) =>
          [
            attr,
            attr === '설정' || (attr === '표시' && value) ? stateName(ref) : describe(ref),
            value,
          ].join(' ')
        )
        .join(', '),
    input: (n: Node) => n.input + (n.forId ? ' 대상 ' + describe(n.forId) : ''),
  };
}

/** 업무 목록의 규칙과 가상 자료를 비교한다. 이름으로 짝지으므로 내부 id만 바뀐 것은 차이가 아니다. */
function compareWork(before: Demo, after: Demo) {
  const changes: DemoChange[] = [];
  const links: LinkChange[] = [];
  const [a, b] = [before.layout!, after.layout!];
  // 검색란은 목록 자리 안에 앱이 그리므로 목록이 있는 화면이다.
  const screenAt = (area: string) => {
    const slot = b.work?.tables.find((t) => partArea(t, 'search') === area);
    const at = slot ? partArea(slot, 'list') : area;
    return after.screens.find((s) => s.nodes.some((n) => n.area === at))?.title ?? '업무 목록';
  };
  const add = (
    kind: ChangeKind,
    text: string,
    areas: [string | undefined, string | undefined],
    points: string[],
    detail: [string, string],
    screen = screenAt(areas[1] ?? areas[0] ?? '')
  ) =>
    changes.push({
      screen,
      kinds: [kind],
      point: points[0] ?? '',
      points: [...new Set(points)],
      ...(areas[0] !== undefined && { before: { text, area: areas[0] } }),
      ...(areas[1] !== undefined && { after: { text, area: areas[1] } }),
      detail: detail.map((d) => d || '없음').join(' → '),
    });
  /** 양쪽 목록에서 서로 다른 것만 차례로 짝지어 알린다. */
  const differing = (x: string[], y: string[]) => {
    const gone = x.filter((d) => !y.includes(d));
    const come = y.filter((d) => !x.includes(d));
    return Array.from({ length: Math.max(gone.length, come.length) }, (_, i): [string, string] => [
      gone[i] ?? '',
      come[i] ?? '',
    ]);
  };
  const shared = (l: Layout) => (l.work?.context ?? []).map((c) => c.label);
  if (a.work && b.work && shared(a).join() !== shared(b).join())
    add(
      '업무 규칙',
      '공통 선택',
      [contextArea, contextArea],
      [...a.work.contextPoints, ...b.work.contextPoints],
      [shared(a).join('·'), shared(b).join('·')]
    );
  const pairs: [WorkTable, WorkTable][] = [];
  pairUp(a.work?.tables ?? [], b.work?.tables ?? [], pairs, (x, y) => x.id === y.id);
  pairUp(a.work?.tables ?? [], b.work?.tables ?? [], pairs, (x, y) => x.title === y.title, true);
  for (const [x, y] of pairs) {
    const at = (part: Part): [string, string] => [partArea(x, part), partArea(y, part)];
    if (x.search?.empty !== y.search?.empty && x.search && y.search)
      add('표시 문구', y.title + ' 빈 결과 안내', at('search'), y.search.points, [
        x.search.empty,
        y.search.empty,
      ]);
    if (describeSearch(x) !== describeSearch(y))
      add(
        '업무 규칙',
        y.title + ' 검색',
        at('search'),
        [...(x.search?.points ?? []), ...(y.search?.points ?? [])],
        [describeSearch(x), describeSearch(y) + sameQuery(x, y)]
      );
    if (x.register && y.register && x.register.label !== y.register.label)
      add('표시 문구', y.title + ' 등록 버튼', at('register'), y.register.points, [
        x.register.label,
        y.register.label,
      ]);
    const rulePart = y.register ? 'register' : 'list';
    const rules = (t: WorkTable) => t.unique.map((u) => describeUnique(t, u));
    const rulePoints = [...x.unique, ...y.unique].flatMap((u) => u.points);
    for (const pair of differing(rules(x), rules(y)))
      add('업무 규칙', y.title + ' 중복 규칙', at(rulePart), rulePoints, pair);
    for (const pair of differing(
      x.unique.map((u) => u.message),
      y.unique.map((u) => u.message)
    ))
      add('표시 문구', y.title + ' 중복 안내', at(rulePart), rulePoints, pair);
    const [old, now] = [describeColumns(x), describeColumns(y)];
    if (old.join() !== now.join()) {
      const pairs = differing(old, now);
      add(
        '업무 규칙',
        y.title + ' 열',
        at('list'),
        [...x.points, ...y.points],
        pairs.length
          ? ([pairs.map(([d]) => d), pairs.map(([, d]) => d)].map((d) =>
              d.filter(Boolean).join(', ')
            ) as [string, string])
          : ([x, y].map((t) => t.columns.map((c) => c.label).join(' ')) as [string, string])
      );
    }
    const both = x.columns.flatMap((c, i) => {
      const k = y.columns.findIndex((d) => d.label === c.label);
      return k < 0 ? [] : [[i, k] as const];
    });
    const rows = differing(
      x.rows.map((r) => both.map(([i]) => r[i]).join(' | ')),
      y.rows.map((r) => both.map(([, k]) => r[k]).join(' | '))
    );
    if (rows.length || x.rows.length !== y.rows.length)
      add(
        '예시 자료',
        y.title + ' 자료 ' + (rows.length || '') + '행',
        at('list'),
        [...x.points, ...y.points],
        [rows[0]?.[0] ?? x.rows.length + '행', rows[0]?.[1] ?? y.rows.length + '행']
      );
  }
  // 요구사항 연결만 옮긴 것은 규칙 변경과 구분한다.
  const pointsAt = (l: Layout, area: string) =>
    workLinks(l)
      .filter((k) => k.area === area)
      .map((k) => k.point)
      .join(', ');
  const slots = pairs.flatMap(([x, y]) =>
    (['list', 'search', 'register'] as const).map((p) => [partArea(x, p), partArea(y, p)] as const)
  );
  for (const [x, y] of [...slots, [contextArea, contextArea] as const]) {
    const [from, to] = [pointsAt(a, x), pointsAt(b, y)];
    if (a.work && b.work && from !== to)
      links.push({ screen: screenAt(y), text: y.split(' · ')[1]!, area: y, from, to });
  }
  const limits = (l: Layout) => (l.unsupported ?? []).map((u) => u.point + ' ' + u.note);
  for (const [x, y] of differing(limits(a), limits(b)))
    add(
      '업무 규칙',
      '미지원 표시',
      ['', ''],
      [x, y].filter(Boolean).map((d) => d.split(' ')[0]!),
      [x, y],
      '지원하지 않는 동작'
    );
  return { changes, links };
}
/** 검색 규칙이 달라졌을 때 같은 검색어로 두 버전의 결과가 갈리는 예. */
function sameQuery(x: WorkTable, y: WorkTable) {
  if (!x.search || !y.search) return '';
  for (const id of y.search.columns) {
    const i = columnAt(y, id);
    const old = x.columns.find((c) => c.label === y.columns[i]!.label)?.id;
    if (!old || !x.search.columns.includes(old)) continue;
    const [one = '', two] = [...new Set(y.rows.map((r) => r[i]!).filter(Boolean))];
    for (const query of [...(two ? [one + ';' + two] : []), one.slice(-3), one]) {
      const [n, k] = [searchRows(x, old, query).length, searchRows(y, id, query).length];
      if (n !== k) return ` (같은 검색어 ‘${query}’ ${n}건 → ${k}건)`;
    }
  }
  return '';
}

const place = (n: Node): DemoPlace => ({
  text: n.name,
  area: n.area,
  ...(n.point && { point: n.point }),
});
const compared = new WeakMap<Version, WeakMap<Version, DemoDiff>>();
export function compareDemos(before: Version, after: Version): DemoDiff {
  const known = compared.get(before) ?? new WeakMap<Version, DemoDiff>();
  compared.set(before, known);
  const diff = known.get(after) ?? compare(before, after);
  known.set(after, diff);
  return diff;
}
function compare(before: Version, after: Version): DemoDiff {
  const unknown: DemoDiff = {
    state: 'unknown',
    changes: [],
    links: [],
    style: false,
    uncertain: true,
    places: [],
  };
  let a: Demo, b: Demo;
  try {
    a = readDemo(before);
    b = readDemo(after);
  } catch {
    // 지금 규칙으로 열 수 없는 이전 시연은 같다고도 다르다고도 하지 않는다.
    return unknown;
  }
  if (a.engine !== b.engine) return unknown;

  const screens: [Screen, Screen][] = [];
  pairUp(a.screens, b.screens, screens, (x, y) => x.key === y.key && x.title === y.title);
  pairUp(a.screens, b.screens, screens, (x, y) => x.title === y.title, true);
  pairUp(a.screens, b.screens, screens, (x, y) => x.key === y.key);
  const left = a.screens.filter((s) => !screens.some(([x]) => x === s));
  const added = b.screens.filter((s) => !screens.some(([, y]) => y === s));

  const nameA = aligned(a, b);
  const nameB = aligned(b, a);
  const targetA = (key: string) => {
    const pair = screens.findIndex(([x]) => x.key === key);
    return pair < 0 ? key && 'before:' + key : String(pair);
  };
  const targetB = (key: string) => {
    const pair = screens.findIndex(([, y]) => y.key === key);
    return pair < 0 ? key && 'after:' + key : String(pair);
  };
  const titleOf = (demo: Demo, keys: string[]) =>
    keys
      .filter(Boolean)
      .map((key) => demo.screens.find((s) => s.key === key)?.title ?? key)
      .join(', 아니면 ');
  const goes = (x: Node, y: Node) => x.go.map(targetA).join() === y.go.map(targetB).join();

  const changes: DemoChange[] = [];
  const links: LinkChange[] = [];
  let style = nameA.css !== nameB.css;
  for (const [x, y] of screens) {
    const screen = y.title;
    const pairs: [Node, Node][] = [];
    const sameBehavior = (n: Node, k: Node) =>
      nameA.input(n) === nameB.input(k) && nameA.state(n) === nameB.state(k) && goes(n, k);
    const same = (n: Node, k: Node) => n.tag === k.tag && n.text === k.text && sameBehavior(n, k);
    // 같은 글자의 요소가 여럿이면 연결까지 같은 것을 먼저 짝지어, 순서만 바뀐 것을 연결 변경으로 보지 않는다.
    pairUp(
      x.nodes,
      y.nodes,
      pairs,
      (n, k) => same(n, k) && n.id === k.id && n.style === k.style && n.point === k.point
    );
    pairUp(x.nodes, y.nodes, pairs, (n, k) => same(n, k) && n.id === k.id && n.style === k.style);
    pairUp(x.nodes, y.nodes, pairs, (n, k) => same(n, k) && n.point === k.point);
    pairUp(x.nodes, y.nodes, pairs, (n, k) => same(n, k) && n.style === k.style);
    pairUp(x.nodes, y.nodes, pairs, same);
    pairUp(x.nodes, y.nodes, pairs, (n, k) => !!n.id && n.id === k.id);
    pairUp(x.nodes, y.nodes, pairs, (n, k) => !!n.text && n.tag === k.tag && n.text === k.text);
    pairUp(x.nodes, y.nodes, pairs, (n, k) => !!n.point && n.tag === k.tag && n.point === k.point);
    pairUp(x.nodes, y.nodes, pairs, (n, k) => n.tag === k.tag && sameBehavior(n, k), true);
    pairUp(x.nodes, y.nodes, pairs, (n, k) => n.tag === k.tag, true);
    pairs.sort((p, q) => x.nodes.indexOf(p[0]) - x.nodes.indexOf(q[0]));
    let last = -1;
    let moved: [Node, Node] | undefined;
    for (const [n, k] of pairs) {
      const at = y.nodes.indexOf(k);
      if (at < last) moved ??= [n, k];
      last = Math.max(last, at);
      const kinds: ChangeKind[] = [];
      const details: string[] = [];
      const note = (kind: ChangeKind, from: string, to: string) => {
        kinds.push(kind);
        details.push((from || '없음') + ' → ' + (to || '없음'));
      };
      if (n.text !== k.text) kinds.push('표시 문구');
      if (nameA.input(n) !== nameB.input(k)) note('입력 조건', n.input, k.input);
      if (!goes(n, k)) note('이동', titleOf(a, n.go), titleOf(b, k.go));
      if (nameA.state(n) !== nameB.state(k)) {
        const show = (list: Node['state']) =>
          list.map((s) => [s.attr, s.ref, s.value].filter(Boolean).join(' ')).join(', ');
        note('상태 변경', show(n.state), show(k.state));
      }
      if (n.style !== k.style) style = true;
      if (n.point !== k.point)
        links.push({ screen, text: k.name, area: k.area, from: n.point, to: k.point });
      if (kinds.length)
        changes.push({
          screen,
          kinds,
          point: k.point || n.point,
          ...((k.points ?? n.points) && { points: k.points ?? n.points }),
          before: place(n),
          after: place(k),
          ...(details.length && { detail: details.join(' / ') }),
        });
    }
    if (moved)
      changes.push({
        screen,
        kinds: ['순서'],
        point: '',
        before: place(moved[0]),
        after: place(moved[1]),
      });
    for (const n of x.nodes)
      if (!pairs.some(([p]) => p === n))
        changes.push({
          screen,
          kinds: ['삭제'],
          point: n.point,
          points: n.points,
          before: place(n),
        });
    for (const k of y.nodes)
      if (!pairs.some(([, p]) => p === k))
        changes.push({
          screen,
          kinds: ['추가'],
          point: k.point,
          points: k.points,
          after: place(k),
        });
  }
  const whole = (s: Screen): DemoPlace => ({
    text: '화면 ‘' + s.title + '’',
    area: s.nodes.find((n) => n.area)?.area,
  });
  const points = (s: Screen) => [
    ...new Set(s.nodes.flatMap((n) => (n.points ? [n.point, ...n.points] : [n.point]))),
  ];
  for (const s of left)
    for (const point of points(s))
      changes.push({ screen: s.title, kinds: ['삭제'], point, before: whole(s) });
  for (const s of added)
    for (const point of points(s))
      changes.push({ screen: s.title, kinds: ['추가'], point, after: whole(s) });
  const first = [a.screens[0], b.screens[0]] as const;
  if (first[0] && first[1] && targetA(first[0].key) !== targetB(first[1].key))
    changes.push({
      screen: first[1].title,
      kinds: ['순서'],
      point: '',
      before: whole(first[0]),
      after: whole(first[1]),
      detail: '처음 열리는 화면',
    });
  if (a.layout && b.layout) {
    const work = compareWork(a, b);
    changes.push(...work.changes);
    links.push(...work.links);
  }
  return {
    state: changes.length || style ? 'changed' : 'same',
    changes,
    links,
    style,
    uncertain: left.length > 0 && added.length > 0,
    places: [
      ...screens.flatMap(([x, y]) => x.nodes.map((n) => ({ ...n, screen: y.title }))),
      ...left.flatMap((s) => s.nodes.map((n) => ({ ...n, screen: s.title }))),
    ].flatMap(({ screen, point, points, area }) =>
      [point, ...(points ?? [])].map((key) => ({ screen, point: key, area }))
    ),
  };
}

export function describeChange({ screen, kinds, before, after, detail }: DemoChange) {
  const names =
    before && after && before.text !== after.text
      ? before.text + ' → ' + after.text
      : (after ?? before)!.text;
  return [screen, kinds.join('·'), names, detail].filter(Boolean).join(' · ');
}

/** 버전으로 남길 차이가 있는지. 화면이 같아도 요구사항 연결을 고쳤으면 버리지 않는다. */
export const hasDifference = (diff: DemoDiff) => diff.state !== 'same' || diff.links.length > 0;
export const describeLink = ({ screen, text, from, to }: LinkChange) =>
  ['요구사항 연결 변경', screen, text, (from || '연결 없음') + ' → ' + (to || '연결 없음')].join(
    ' · '
  );

/** 비교 결과 한 줄 한 줄. 화면의 수정 결과와 전달본의 변경내역이 같은 글을 쓴다. */
export function diffLines(diff: DemoDiff) {
  const links = diff.links.map(describeLink);
  if (diff.state === 'same') return ['화면과 동작 차이 없음', ...links];
  if (diff.state === 'unknown') return ['비교 불가 · 화면 구성 방식이 달라 직접 확인해야 합니다'];
  return [
    ...diff.changes.map(describeChange),
    ...(diff.style ? ['스타일 변경 · 색, 크기, 배치 등 모양이 달라짐'] : []),
    ...(diff.uncertain ? ['화면 이름이 바뀐 것인지 새 화면인지 확정하지 못한 곳이 있습니다'] : []),
    ...links,
  ];
}

export type RequestOutcome = RequestedItem & {
  /** 요청한 곳의 화면이 실제로 달라졌는지. 요청대로 됐다는 뜻은 아니다. */
  outcome: '차이 확인' | '연결만 변경' | '차이 없음' | '비교 불가';
  /** 개발자가 새 버전 확인표에서 판단한 결과. 확인하기 전에는 미확인이다. */
  behavior: '통과' | '실패' | '미확인';
  changes: DemoChange[];
  links: LinkChange[];
};
/**
 * 요청마다 그 위치나 요구사항에서 달라진 곳을 찾는다.
 * 연결을 모르는 변경이 같은 화면에 있으면 요청의 결과일 수 있으므로 '차이 없음'이라고 하지 않는다.
 * 위치도 요구사항도 없는 요청은 한 건뿐이어도 어느 변경이 그 결과인지 알 수 없어, 변경이 있으면 '비교 불가'다.
 */
export function requestOutcomes(
  diff: DemoDiff,
  items: RequestedItem[],
  after: Version
): RequestOutcome[] {
  return items.map((item) => {
    const located = !!item.area || !!item.point;
    const changes = diff.changes.filter(
      (c) =>
        (item.area && c.before?.area === item.area) ||
        (item.point &&
          (c.point === item.point ||
            c.points?.includes(item.point) ||
            c.before?.point === item.point))
    );
    const links = diff.links.filter(
      (l) =>
        (item.area && l.area === item.area) ||
        (item.point && [l.from, l.to].some((keys) => keys.split(', ').includes(item.point!)))
    );
    const screens = new Set(
      diff.places
        .filter(
          (p) => (item.area && p.area === item.area) || (item.point && p.point === item.point)
        )
        .map((p) => p.screen)
    );
    const loose =
      diff.style ||
      diff.uncertain ||
      diff.changes.some(
        (c) => !c.point && !c.points?.length && (!screens.size || screens.has(c.screen))
      );
    const outcome =
      diff.state === 'unknown'
        ? '비교 불가'
        : changes.length
          ? '차이 확인'
          : links.length
            ? '연결만 변경'
            : hasDifference(diff) && (!located || (diff.state === 'changed' && loose))
              ? '비교 불가'
              : '차이 없음';
    const check = item.point && after.checks?.[item.point]?.state;
    return {
      ...item,
      outcome,
      behavior: check ? (check === '반영됨' ? '통과' : '실패') : '미확인',
      changes,
      links,
    };
  });
}
/** 화면이 달라진 것을 확인하지 못한 요청. 새 버전에서 다시 볼 수 있게 다음 수정 요청에 남긴다. */
export const toReview = (results: RequestOutcome[]) =>
  results.filter((r) => r.outcome !== '차이 확인');
/** 어느 요청에도 연결되지 않은 변경. */
export const otherChanges = (diff: DemoDiff, results: RequestOutcome[]) =>
  diff.changes.filter((c) => !results.some((r) => r.changes.includes(c)));
export const otherLinks = (diff: DemoDiff, results: RequestOutcome[]) =>
  diff.links.filter((l) => !results.some((r) => r.links.includes(l)));
