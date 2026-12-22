import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { analysisParts, sendScope } from './analysis-parts';
import { evidenceOf, referencesOf } from './generation-input';
import type { Source } from './meeting';
import { areasOf } from './source-areas';
import { readDocument } from './read-document';

// 가상의 여러 시트 자료에서 시트 이름과 머리글이 끝까지 따라가는지, 무엇을 빼는지 드러나는지 확인한다.
const cell = (text: string) => `<c t="inlineStr"><is><t>${text}</t></is></c>`;
const sheetXml = (rows: string[][]) =>
  strToU8(
    `<worksheet>${rows.map((r) => `<row>${r.map(cell).join('')}</row>`).join('')}</worksheet>`
  );
/** 시트 번호(sheetId)와 파일 번호가 다르고 숨긴 시트가 있는 파일. */
const book = () =>
  new File(
    [
      new Uint8Array(
        zipSync({
          'xl/workbook.xml': strToU8(
            '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
              '<sheet name="회의 메모" sheetId="7" r:id="rId1"/>' +
              '<sheet name="옛 요금" sheetId="1" state="hidden" r:id="rId2"/>' +
              '</sheets></workbook>'
          ),
          'xl/_rels/workbook.xml.rels': strToU8(
            '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/>' +
              '<Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>'
          ),
          'xl/worksheets/sheet1.xml': sheetXml([
            ['안건', '결정'],
            ['조회', '이름으로 찾기'],
          ]),
          'xl/worksheets/sheet2.xml': sheetXml([
            ['등급', '요금'],
            ['VIP', '150000'],
          ]),
        })
      ),
    ],
    '가상.xlsx'
  );
/** 여러 언어 문구가 이어지다 가운데에 결정이 섞인 시트. */
const phrases = (count: number, decision?: string): Source => {
  const rows = Array.from(
    { length: count },
    (_, i) => `text.${i}\t문구 ${i}\tPhrase ${i}\tフレーズ ${i}`
  );
  if (decision) rows.splice(Math.floor(count / 2), 0, decision);
  return {
    name: '다국어.xlsx',
    kind: '기타',
    body: ['문구', '키\t한국어\t영어\t일본어', ...rows].join('\n'),
    sheets: [{ name: '문구', line: 0 }],
  };
};
const memo = (body: string): Source => ({ name: '회의록', kind: '회의록', body });
const sentText = (sources: Source[]) =>
  analysisParts(sources)
    .map((p) => p.sources)
    .join('\n');

describe('시트와 머리글', () => {
  it('시트 이름을 파일 관계로 맞추고 숨긴 시트를 읽었다고 알린다', async () => {
    const doc = await readDocument(book());
    expect(doc.body.split('\n')).toEqual([
      '회의 메모',
      '안건\t결정',
      '조회\t이름으로 찾기',
      '옛 요금',
      '등급\t요금',
      'VIP\t150000',
    ]);
    expect(doc.sheets).toEqual([
      { name: '회의 메모', line: 0 },
      { name: '옛 요금', line: 3, hidden: true },
    ]);
    expect(sendScope([doc]).hidden).toEqual(['가상.xlsx · 옛 요금']);
  });
  it('묶음이 표 가운데에서 나뉘어도 자료 이름, 시트 이름, 열 이름이 원래 번호로 따라간다', () => {
    const parts = analysisParts([phrases(4000)]);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) {
      expect(part.sources).toMatch(/^S1 · 기타 · 1차 · 다국어\.xlsx/);
      expect(part.sources).toContain('S1:1 문구\n');
      expect(part.sources).toContain('S1:2 키\t한국어\t영어\t일본어');
    }
    // 나뉘어도 모든 줄이 한 번씩 간다.
    const refs = parts.flatMap((p) => p.sources.match(/^S1:\d+(?= text\.)/gm) ?? []);
    expect(refs).toHaveLength(4000);
    expect(new Set(refs).size).toBe(4000);
  });
  it('표 가운데 한 칸짜리 결정이 끼어도 그 아래 값의 머리글은 시트의 열 이름이다', () => {
    const source = phrases(40, '결정: 영어 문구는 다음 차수에 넣는다');
    const line = source.body.split('\n').findIndex((l) => l.startsWith('text.30')) + 1;
    const { evidence } = evidenceOf({ sources: [source] }, [
      { id: 'R1', text: '문구 30', refs: ['S1:' + line] },
    ]);
    expect(evidence[0]!.lines).toContain('S1:2 키\t한국어\t영어\t일본어');
  });
});

describe('전송 한도', () => {
  it.each([
    [110000, 1],
    [110001, 2],
  ])('번호를 붙인 글이 %i자면 %i묶음이다', (size, count) => {
    const intro = 'S1 · 회의록 · 1차 · 회의록'.length;
    const first = '가'.repeat(50000);
    const last = '나'.repeat(size - intro - first.length - 'S1:1 S1:2 '.length);
    expect(analysisParts([memo(first + '\n' + last)])).toHaveLength(count);
  });
  it('탭과 따옴표로 두 배가 되는 표도 묶음마다 요청 한도를 넘지 않는다', () => {
    const body = Array.from({ length: 5200 }, (_, i) => `"${i}"\t"\t"\t"\t"\t"\t"\t"\t"`).join(
      '\n'
    );
    const parts = analysisParts([{ name: '기호.xlsx', kind: '기타', body }]);
    for (const part of parts) expect(JSON.stringify(part.sources).length).toBeLessThan(170000);
    expect(parts.flatMap((p) => p.sources.match(/^S1:\d+ "/gm) ?? []).length).toBeGreaterThan(5199);
    expect(sendScope([{ name: '기호.xlsx', kind: '기타', body }]).oversized).toEqual([]);
  });
  it.each([
    [9, 1],
    [10, 1],
    [11, 2],
  ])('이미지 %i장은 %i묶음이고 한 장도 빠지지 않는다', (count, expected) => {
    const images = Array.from({ length: count }, (_, i) => ({
      name: '' + i,
      body: '',
      image: 'x' + i,
    }));
    const parts = analysisParts([memo('조회'), ...images]);
    expect(parts).toHaveLength(expected);
    expect(parts.flatMap((p) => p.materials.map((x) => x.name))).toEqual(images.map((x) => x.name));
  });
});

describe('용도 추천과 값만 찾기', () => {
  const only = (s: Source): Source => ({ ...s, lookup: [s.sheets?.[0]?.name ?? ''] });
  it('반복 값 표, 결정이 섞인 표, 회의 표를 구분하고 고르기 전에는 모두 보낸다', () => {
    const plain = phrases(60);
    const mixed = phrases(60, 'text.x\t환불 문구\t\t\t운영팀과 합의: 환불은 3일 안에');
    const agenda: Source = {
      ...phrases(0),
      body: [
        '문구',
        '번호\t안건\t결과',
        ...Array.from({ length: 40 }, (_, i) => `${i}\t조회 ${i}\t넣기`),
      ].join('\n'),
    };
    const purpose = (s: Source) => areasOf(s).map((a) => a.purpose);
    expect(purpose(plain)).toEqual(['값 조회용']);
    expect(purpose(mixed)).toEqual(['혼합']);
    expect(purpose(agenda)).toEqual(['회의·결정']);
    expect(purpose({ ...plain, kind: '회의록' })).toEqual(['회의·결정']);
    expect(purpose(memo('짧은 글'))).toEqual(['회의·결정']);
    for (const s of [plain, mixed, agenda])
      expect(sentText([s]).match(/^S1:\d+/gm)).toHaveLength(s.body.split('\n').length);
  });
  it.each([
    ['결정이라는 말이 있는 행', 'text.x\t환불은 3일 안에 하기로 함\tx\tx'],
    ['거의 빈 열에 적힌 글', 'text.x\t환불\tRefund\t払戻\t창구에서만 받는다'],
    ['한 칸짜리 줄', '환불은 창구에서만 받는다'],
  ])('값만 찾기로 골라도 %s은 보낸다', (_, line) => {
    const source = only(phrases(200, line));
    expect(sentText([memo('조회'), source])).toContain(line);
    expect(sentText([memo('조회'), source])).not.toContain('text.7\t');
  });
  it('회의록에 이름이 나온 행은 머리글과 원래 번호로 함께 보내고, 뺀 줄 수를 AI와 사용자에게 알린다', () => {
    const sources = [memo('문구 150 자리를 고치기로 함'), only(phrases(200))];
    const text = sentText(sources);
    expect(text).toContain('S2:2 키\t한국어\t영어\t일본어');
    expect(text).toContain('S2:153 text.150\t문구 150');
    expect(text).toMatch(/값 조회용 표의 반복 값 199줄은 보내지 않음/);
    expect(sendScope(sources).skipped[0]).toMatch(/^다국어\.xlsx · 문구 · 반복 값 199줄$/);
    expect(sendScope(sources).sent).toBeLessThan(sendScope(sources).characters / 5);
  });
  it('본문을 고쳐 시트 위치가 어긋나면 나누지 않고 모두 보낸다', () => {
    const source = only(phrases(100));
    const edited = { ...source, body: '덧붙인 줄\n' + source.body };
    expect(sentText([edited]).match(/^S1:\d+/gm)).toHaveLength(103);
  });
  it('시연에는 이름으로 찾은 요금 행과 머리글을 주고, 못 찾은 값은 미확인으로 남긴다', () => {
    const rows = Array.from({ length: 40 }, (_, i) => `등급${i}석\t${1000 + i}`);
    const prices: Source = only({
      name: '요금.xlsx',
      body: ['요금표', '등급\t요금', 'VIP석\t150000', '빈값석\t', ...rows].join('\n'),
      sheets: [{ name: '요금표', line: 0 }],
    });
    const { references, unverified } = referencesOf({ sources: [prices] }, [
      { id: 'R1', text: 'VIP석 요금을 보여 준다' },
      { id: 'R2', text: '시야제한석 요금을 보여 준다' },
      { id: 'R3', text: '이름으로 조회한다' },
    ]);
    expect(references[0]!.lines).toEqual(['S1:2 등급\t요금', 'S1:3 VIP석\t150000']);
    expect(unverified).toEqual([{ point: 'R2', columns: ['요금'] }]);
  });
});
