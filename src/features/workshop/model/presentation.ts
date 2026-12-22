import type { Meeting, Presentation, Version } from './meeting';
import { trackingHtml } from './tracking-html';
import { decisionGroups, proposalText, trackingRows } from './tracking';
import { prototypeHtml } from './prototype';

export function preparePresentation(m: Meeting, n: number): Presentation {
  const v = m.versions[n - 1]!;
  const prior = m.presentations ?? [];
  const previous = prior.at(-1);
  const round = prior.length + 1;
  const { title, summary, points, tasks, questions } = v.notes;
  const rows = trackingRows(points, m.sources, v);
  const heading = '# ' + title + ' · ' + round + '차 시연 · v' + n + '\n\n';
  const files: Record<string, string> = {
    [round + '차시연.html']: trackingHtml(m, n, round),
    '시연진행자료.md':
      heading +
      [
        summary,
        '## 확인 순서',
        ...rows
          .filter((r) => r.shown)
          .map(
            (r) =>
              '- ' + r.id + ' ' + r.text + ' → ' + (r.areas.join(', ') || '화면 연결 확인 필요')
          ),
        '## 열린 질문',
        questions,
        '## 개발 할 일',
        tasks,
      ].join('\n'),
    '합의사항.md':
      heading +
      rows
        .map(
          (r) =>
            '- ' +
            r.id +
            ' [' +
            r.status +
            ' · ' +
            (r.scope ?? (r.shown ? '시연 포함' : '시연 제외')) +
            '] ' +
            r.text +
            ' ' +
            r.session
        )
        .join('\n'),
    '결정필요항목.md':
      heading +
      decisionGroups(rows)
        .map(
          (g) =>
            '## ' +
            g.owner +
            '\n' +
            g.items
              .map(
                (r) =>
                  '- ' +
                  r.id +
                  ' ' +
                  r.text +
                  ' ' +
                  [
                    r.status,
                    r.scope,
                    r.review,
                    proposalText(r),
                    r.question,
                    r.plan?.state,
                    r.plan?.note,
                  ]
                    .filter(Boolean)
                    .join(' · ')
              )
              .join('\n')
        )
        .join('\n\n'),
  };
  if (previous) {
    const old = m.versions[previous.version - 1]!.notes.points;
    const changes = Array.from(new Set([...old, ...points].map((p) => p.id))).flatMap((id) => {
      const a = old.find((p) => p.id === id),
        b = points.find((p) => p.id === id);
      const state = (p: typeof a) =>
        [p?.status, p?.scope, p?.owner, p?.review, p?.question].filter(Boolean).join(' · ');
      if (a?.text === b?.text && state(a) === state(b)) return [];
      return [
        '- ' +
          id +
          ' ' +
          (a?.text ?? '신규') +
          ' → ' +
          (b?.text ?? '삭제') +
          (state(a) !== state(b) ? ' (' + state(a) + ' → ' + state(b) + ')' : ''),
      ];
    });
    files['변경내역.md'] =
      heading +
      [
        '## 직전 시연 v' + previous.version + ' 대비',
        ...changes,
        '## 화면 변경',
        ...(n < previous.version ? ['- 이전 작업본 v' + n + ' 선택'] : []),
        ...m.versions
          .slice(previous.version, n)
          .map(
            (x, i) => '- v' + (previous.version + i + 1) + ' ' + (x.summary ?? '변경 요약 없음')
          ),
      ].join('\n');
  }
  return { version: n, createdAt: new Date().toISOString(), files };
}

// 개발자가 확인한 화면의 표시 문구만 바꾼다. 입력값, 연결 키, 실행 코드는 편집하지 않는다.
export function editLabels(v: Version, find: string, replacement: string): Version {
  const next: Version = {
    kind: v.kind,
    notes: v.notes,
    live: v.live,
    revision: v.revision,
    sourceCount: v.sourceCount,
    request: '',
    createdAt: new Date().toISOString(),
    summary: '문구 변경 · ' + find + ' → ' + replacement,
  };
  let count = 0;
  const replace = (s: string) => {
    if (s.trim() !== find) return s;
    count++;
    return s.replace(find, () => replacement);
  };
  if (v.design)
    next.design = {
      ...v.design,
      screens: v.design.screens.map((s) => ({
        ...s,
        title: replace(s.title),
        items: s.items.map((i) => ({ ...i, label: replace(i.label) })),
      })),
    };
  if (v.layout) {
    const doc = new DOMParser().parseFromString('', 'text/html');
    const t = doc.createElement('template');
    t.innerHTML = v.layout.html;
    const walker = doc.createTreeWalker(t.content, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (
        node.parentElement?.localName !== 'option' &&
        node.parentElement?.localName !== 'textarea'
      )
        node.nodeValue = replace(node.nodeValue ?? '');
    }
    next.layout = { ...v.layout, html: t.innerHTML };
  }
  if (!count || !find || !replacement || find === replacement)
    throw Error('바꿀 화면 문구 전체와 새로운 문구를 입력하세요.');
  next.source = prototypeHtml(next);
  return next;
}
