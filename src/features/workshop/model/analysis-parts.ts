import type { Material, Source } from './meeting';
import { sourceLabel, splitRef } from './organize-minutes';
import { imageBytes, imageLimit, requestLimit, sentSize } from './request-limits';
import { areasOf, chosenLines, sheetsOf } from './source-areas';
import { tableHeaders } from './source-table';

/** 자료를 AI에 보낼 묶음으로 나누고, 보내기 전에 무엇이 가고 빠지는지 알려 준다. */
const partLimit = 110000;
const tooLong = (line: string) => line.length > partLimit || sentSize(line) + 2 > requestLimit;

/** 자료 중 화면 이미지(피그마 시안 등). AI에는 materials로 보내고 링크 주소는 보내지 않는다. */
export const sourceImages = (sources: Source[]) =>
  sources.flatMap((s) =>
    s.image ? [{ name: s.name, kind: 'image' as const, image: s.image }] : []
  );
type Part = { sources: string; materials: (Material & { image: string })[] };
/** room은 자료 글에 쓸 수 있는 크기(JSON 기준), from은 새로 읽을 첫 자료다. 번호는 회의의 자료 순서 그대로다. */
type Scope = { room?: number; from?: number };

/** 'S2 · 기타 · 1차 · 이름' 머리와 그 자료의 보낼 줄. head는 묶음이 이어질 때 다시 적을 머리다. */
function documents(sources: Source[], from: number) {
  const choices = chosenLines(sources);
  return sources.flatMap((s, i) => {
    if (i < from || !s.body.trim()) return [];
    const lines = s.body.split('\n');
    const sheets = sheetsOf(s);
    const numbered = (n: number) => 'S' + (i + 1) + ':' + (n + 1) + ' ' + lines[n]!.trim();
    const title = sourceLabel(s, i) + ' · ' + s.name;
    const notes = choices[i]!.skipped.filter((x) => x.count).map(
      (x) =>
        '(' +
        [x.name, '값 조회용 표의 반복 값 ' + x.count + '줄은 보내지 않음'].join(' ').trim() +
        ')'
    );
    return [
      {
        intro: [title, ...notes],
        rows: choices[i]!.lines.map((n) => ({ n, text: numbered(n) })),
        /** n번째 줄부터 새 묶음이 될 때 뜻을 잃지 않게 붙이는 자료 이름, 시트 이름, 열 이름. */
        head(n: number) {
          const sheet = sheets.findLast((x) => x.line <= n)?.line;
          const above = [...(sheet === undefined ? [] : [sheet]), ...tableHeaders(lines, n, sheet)];
          return [title + ' (이어서)', ...[...new Set(above)].filter((x) => x < n).map(numbered)];
        },
      },
    ];
  });
}
// 큰 자료만 나누어 읽는다. 각 부분의 원래 줄 번호를 유지해 최종 근거를 원문에서 확인한다.
export function analysisParts(
  sources: Source[],
  { room = requestLimit, from = 0 }: Scope = {}
): Part[] {
  const parts: Part[] = [];
  let current: string[] = [];
  let length = 0;
  let size = 0;
  const add = (text: string) => {
    current.push(text);
    length += text.length;
    size += sentSize(text) + 2;
  };
  const full = (text: string) =>
    length + text.length > partLimit || size + sentSize(text) + 2 > room;
  function close() {
    if (current.length) parts.push({ sources: current.join('\n'), materials: [] });
    current = [];
    length = size = 0;
  }
  for (const { intro, rows, head } of documents(sources, from)) {
    if (current.length) add('');
    intro.forEach(add);
    for (const { n, text } of rows) {
      if (tooLong(text)) throw Error('한 줄이 너무 깁니다. 문단으로 나누어 주세요.');
      if (full(text)) {
        close();
        head(n).forEach(add);
        if (full(text)) {
          // 머리글까지 넣을 자리가 없으면 줄이 빠지는 것보다 머리글이 없는 편이 낫다.
          current = [];
          length = size = 0;
          if (full(text)) throw Object.assign(Error('size'), { code: 'size' });
        }
      }
      add(text);
    }
  }
  close();
  let index = 0;
  for (const image of sourceImages(sources.slice(from))) {
    let part = parts[index];
    if (
      part &&
      (part.materials.length >= imageLimit ||
        JSON.stringify(part.materials).length + image.image.length > imageBytes)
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

/** 진행 표시에 쓰는 묶음의 자료 종류. 예: '회의록·개발 기획'. */
export function partLabel(part: Part, sources: Source[]) {
  const kinds = new Set<string>();
  for (const [ref] of part.sources.matchAll(/^S\d+:\d+/gm)) {
    const at = splitRef(ref);
    if (at) kinds.add(sources[at.source]?.kind ?? '기타');
  }
  if (part.materials.length) kinds.add('이미지');
  return [...kinds].join('·');
}
/** 합칠 때 함께 보내는 자료 목록. 묶음 결과의 번호가 어느 자료, 몇 차, 어느 시트인지 알려 준다. */
export const sourceOutline = (sources: Source[]) =>
  sources.flatMap((s, i) =>
    s.body.trim()
      ? [
          [
            sourceLabel(s, i),
            s.name,
            ...sheetsOf(s).map((x) => x.name + ' ' + (x.line + 1) + '줄부터'),
          ].join(' · '),
        ]
      : []
  );
/** 값만 찾기로 골라 분석에 보내지 않는 범위. */
export const skippedValues = (sources: Source[]) =>
  chosenLines(sources).flatMap(({ skipped }, i) =>
    skipped
      .filter((x) => x.count)
      .map(
        (x) =>
          [sources[i]!.name, x.name].filter(Boolean).join(' · ') +
          ' · 반복 값 ' +
          x.count.toLocaleString('ko-KR') +
          '줄'
      )
  );

/** 분석을 누르기 전에 보여 주는 전송 범위. gaps와 links는 AI가 읽지 못하는 것의 이름이다. */
export function sendScope(sources: Source[], scope: Scope = {}) {
  const { from = 0 } = scope;
  const read = sources.slice(from);
  const written = read.filter((s) => s.body.trim());
  const oversized = written.filter((s) => s.body.split('\n').some((line) => tooLong(line.trim())));
  const parts = oversized.length ? [] : analysisParts(sources, scope);
  const lines = chosenLines(sources).slice(from);
  return {
    documents: written.length,
    characters: written.reduce((sum, s) => sum + s.body.length, 0),
    /** 값만 찾기로 고른 표를 뺀 뒤 실제로 보내는 본문. */
    sent: read.reduce((sum, s, i) => {
      const { skipped, lines: chosen } = lines[i]!;
      if (!skipped.length) return sum + s.body.length;
      const all = s.body.split('\n');
      return sum + chosen.reduce((n, at) => n + all[at]!.length + 1, 0);
    }, 0),
    images: read.filter((s) => s.image).length,
    parts: parts.length,
    links: read.filter((s) => s.link && !s.body.trim() && !s.image).map((s) => s.link!),
    gaps: read.flatMap((s) => (s.gaps ?? []).map((gap) => s.name + ' · ' + gap)),
    hidden: read.flatMap((s) =>
      (s.sheets ?? []).filter((x) => x.hidden).map((x) => s.name + ' · ' + x.name)
    ),
    skipped: skippedValues(sources),
    oversized: oversized.map((s) => s.name + ' · 한 줄이 11만 자를 넘습니다'),
  };
}

/** 추천한 표를 모두 값만 찾기로 바꿨을 때 줄어드는 묶음 수. 줄지 않으면 undefined. */
export function lookupSaving(
  sources: Source[],
  scope: Scope = {},
  now = sendScope(sources, scope).parts
) {
  if (now < 2) return undefined;
  const names: string[] = [];
  const chosen = sources.map((s, i) => {
    const tables = areasOf(s).filter((a) => a.values.length);
    const added = tables.filter((a) => !s.lookup?.includes(a.name));
    if (i < (scope.from ?? 0) || !added.length) return s;
    names.push(...added.map((a) => [s.name, a.name].filter(Boolean).join(' · ')));
    return { ...s, lookup: tables.map((a) => a.name) };
  });
  const then = names.length ? sendScope(chosen, scope).parts : now;
  return then < now ? { now, then, names } : undefined;
}
