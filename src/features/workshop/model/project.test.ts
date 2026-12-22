import { sendScope } from './analysis-parts';
import { expect, it } from 'vitest';
import { inDemo } from './requirements';
import { makeMeeting, type Point } from './meeting';
import { trackingRows, decisionGroups } from './tracking';
import { organizeMinutes } from './organize-minutes';
import { readDocument } from './read-document';
import { zipSync, strToU8 } from 'fflate';

const excluded: Point = { id: 'R1', status: '합의', text: '정산', scope: '제외', included: true };
it('합의한 제외·보류는 시연에 들어가지 않는다', () => {
  expect(inDemo(excluded)).toBe(false);
  expect(inDemo({ ...excluded, scope: '보류' })).toBe(false);
});
it('합의했어도 기획과 다르면 결정 목록에 남는다', () => {
  const rows = trackingRows(
    [
      {
        id: 'R1',
        text: '발권',
        status: '합의',
        plan: { state: '일부·차이', note: '조회만', refs: [] },
      },
    ],
    []
  );
  expect(decisionGroups(rows)[0]?.items[0]?.id).toBe('R1');
});
it('상세 분석에서 누락된 안건과 다른 문장에 연결된 근거를 확인한다', () => {
  const m = makeMeeting('가상', '2026-01-01', [{ name: '회의', body: '공연 등록\n정산 제외' }]);
  const r = organizeMinutes(
    m,
    {
      title: '가상',
      summary: '방향',
      teams: [],
      questions: '',
      tasks: '',
      points: [
        {
          id: 'R1',
          text: '공연 등록',
          refs: ['S1:2'],
          quote: '공연 등록',
          owner: '',
          plan: { state: '', refs: [], note: '' },
          status: '합의',
        },
      ],
    },
    true
  );
  expect(r.points[1]?.review).toContain('누락');
  expect(r.points[0]?.status).toBe('미확정');
  expect(r.points.filter(inDemo)).toHaveLength(0);
});
it('엑셀에서 시트와 빈 열, 공유 문자열을 보존한다', async () => {
  const data = zipSync({
    'xl/sharedStrings.xml': strToU8('<sst><si><t>발권</t></si></sst>'),
    'xl/worksheets/sheet1.xml': strToU8(
      '<worksheet><row><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>제외</t></is></c></row></worksheet>'
    ),
  });
  const doc = await readDocument({
    name: '기획.xlsx',
    size: data.length,
    arrayBuffer: async () => data.buffer,
  } as File);
  expect(doc.body).toContain('발권\t\t제외');
});

it('전달한 회차를 보존하고 다음 차수는 직전 전달본과 비교한다', async () => {
  const { preparePresentation } = await import('./presentation');
  const { version } = await import('./meeting');
  const m = makeMeeting('가상', '2026-01-01', [{ name: '회의', body: '조회' }]);
  m.versions = [version(m, '', 'check', false)];
  const first = preparePresentation(m, 1);
  m.presentations = [first];
  m.points = [{ id: 'R1', text: '검색' }];
  m.versions.push(version(m, '', 'check', false));
  const second = preparePresentation(m, 2);
  expect(first.files['1차시연.html']).not.toContain('검색');
  expect(second.files['변경내역.md']).toContain('조회 → 검색');
  expect(second.files['2차시연.html']).toContain('검색');
});

it('자료 묶음이 바뀌어도 원문 번호와 전체 이미지가 남는다', async () => {
  const { analysisParts } = await import('./analysis-parts');
  const parts = analysisParts([
    { name: '가상', body: 'a'.repeat(65000) + '\n' + 'b'.repeat(65000) },
    ...Array.from({ length: 11 }, (_, i) => ({ name: '화면' + i, body: '', image: 'png' + i })),
  ]);
  expect(parts).toHaveLength(2);
  expect(parts[1]!.sources).toContain('S1:2 ');
  expect(parts.flatMap((p) => p.materials)).toHaveLength(11);
});

it('점검표 화면과 연결, 회차 문서는 합의와 별도로 개발 범위를 지킨다', async () => {
  const { preparePresentation } = await import('./presentation');
  const { createRevision, emptyDraft } = await import('./revision');
  const { requirementLinks } = await import('./requirements');
  const m = makeMeeting('가상', '2026-01-01', []);
  m.points = [
    excluded,
    { ...excluded, id: 'R2', text: '발권', scope: '반영' },
    { ...excluded, id: 'R3', text: '환불', scope: '보류' },
  ];
  const v = createRevision(m, emptyDraft, 'check', false);
  m.versions = [v];
  const files = preparePresentation(m, 1).files;
  const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
  const screen = parse(parse(files['1차시연.html']!).querySelector('iframe')!.srcdoc);
  expect([...screen.querySelectorAll('label')].map((el) => el.textContent)).toEqual(['발권']);
  expect([...requirementLinks(v)]).toEqual([['R2', ['요구사항 1']]]);
  expect(files['결정필요항목.md']).toMatch(/R3 환불.*보류/);
  expect(files['시연진행자료.md']).not.toMatch(/정산|환불/);
  expect(files['합의사항.md']).toContain('제외');
});

it('엑셀의 읽지 않는 셀 메모를 위치와 함께 알린다', async () => {
  const sheet = '<worksheet><row><c r="A1"><v>1</v></c></row></worksheet>';
  const file = (extra: Record<string, Uint8Array>) =>
    new File(
      [new Uint8Array(zipSync({ 'xl/worksheets/sheet1.xml': strToU8(sheet), ...extra }))],
      '가상.xlsx'
    );
  const comments =
    '<comments><commentList><comment ref="B3"><text/></comment></commentList></comments>';
  const read = await readDocument(file({ 'xl/comments1.xml': strToU8(comments) }));
  expect(read.gaps).toEqual(['셀 메모 1개(B3)를 읽지 않음']);
  expect((await readDocument(file({}))).gaps).toBeUndefined();
});
it('보내는 범위는 본문 없는 링크, 읽지 않은 부분, 너무 큰 자료를 이름으로 알린다', () => {
  const kind = '회의록' as const;
  const scope = sendScope([
    { name: '회의 내용', body: '가'.repeat(100), kind },
    { name: '표.xlsx', body: '값', kind, gaps: ['셀 메모 1개(B3)를 읽지 않음'] },
    { name: '정책', body: '', kind: '기타', link: 'https://example.com/policy' },
    { name: '긴 줄', body: '나'.repeat(120000), kind },
  ]);
  expect(scope).toMatchObject({
    documents: 3,
    links: ['https://example.com/policy'],
    gaps: ['표.xlsx · 셀 메모 1개(B3)를 읽지 않음'],
    oversized: ['긴 줄 · 한 줄이 11만 자를 넘습니다'],
  });
});
