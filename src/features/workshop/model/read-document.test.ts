import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { lookupSaving, sendScope } from './analysis-parts';
import { guessKind } from './meeting';
import { readDocument } from './read-document';

const file = (name: string, text: string) => new File([text], name);
const read = (name: string, text: string) => readDocument(file(name, text));
const picture = 'data:image/png;base64,iVBORw0KGgo=';
const plan = {
  docTitle: '공연 관리 기획안',
  figmaToken: 'secret-value-1234',
  selectedSpecId: 'spec-1797417575497',
  specs: [
    {
      id: 'spec-1797417575497',
      code: 'PRT-001',
      title: '발권 화면',
      figmaUrl: 'https://www.figma.com/design/abc',
      images: [
        {
          name: '발권.png',
          src: picture,
          questions: [
            {
              title: '재발권 기준',
              content: '재발권은 누가 하나요?\n수수료는 5000원인가요?',
              status: 'RESOLVED',
              answers: [
                { content: '모두 가능합니다.', isAccepted: false },
                { content: '관리자만 가능합니다.', imageUrl: picture, isAccepted: true },
              ],
            },
          ],
        },
      ],
      statusLogs: [{ type: 'EDIT', summary: '예전 문구로 변경' }],
    },
  ],
};

describe('JSON', () => {
  it('질문과 답변, 채택 여부를 어느 화면의 것인지와 함께 읽는다', async () => {
    const { body } = await read('기획안.json', JSON.stringify(plan));
    const lines = body.split('\n');
    expect(body).toContain('code: PRT-001 · title: 발권 화면');
    expect(lines).toContain('수수료는 5000원인가요?');
    const accepted = lines.find((l) => l.includes('관리자만 가능합니다.'))!;
    expect(accepted).toContain('isAccepted: true');
    expect(accepted).toContain('[specs 1 > images 1 > questions 1 > answers 2]');
    expect(lines.find((l) => l.includes('모두 가능합니다.'))).toContain('isAccepted: false');
  });
  it('비밀값은 본문과 안내 어디에도 남기지 않고, 뺀 것을 알린다', async () => {
    const doc = await read('기획안.json', JSON.stringify(plan));
    expect(JSON.stringify(doc)).not.toContain('secret-value-1234');
    expect(doc.body).not.toMatch(/base64|figma\.com|1797417575497|예전 문구/);
    expect(doc.gaps).toEqual([
      '그림 2장을 읽지 않음',
      '변경 이력 1건을 읽지 않음',
      '비밀값으로 보이는 항목 1개를 뺌',
    ]);
  });
  it('이름이 비밀번호여도 정책 문장은 읽고, 이름이 평범해도 토큰 모양이면 뺀다', async () => {
    const doc = await read(
      'a.json',
      JSON.stringify({ password: '비밀번호는 8자 이상', memo: 'figd_abcdefghijklmnop1234' })
    );
    expect(doc.body).toContain('비밀번호는 8자 이상');
    expect(JSON.stringify(doc)).not.toContain('figd_');
  });
  it('0과 날짜, 값만 있는 목록을 남긴다', async () => {
    const { body } = await read(
      'a.json',
      JSON.stringify({ 요금: 0, 예매일: '2026-10-01', 등급: ['R', 'S'] })
    );
    expect(body).toBe('요금: 0 · 예매일: 2026-10-01 · 등급: R, S');
  });
  it('그림이 커서 10MB를 넘어도 글을 읽는다', async () => {
    const doc = await read(
      '큰.json',
      JSON.stringify({ 제목: '발권', src: picture + 'A'.repeat(11000000) })
    );
    expect(doc.body).toBe('제목: 발권');
    await expect(read('큰.txt', 'A'.repeat(11000000))).rejects.toThrow('10MB');
  });
  it('깨진 JSON과 읽을 글이 없는 JSON을 구분해 거절한다', async () => {
    await expect(read('a.json', '{"a":')).rejects.toThrow('JSON 형식');
    await expect(read('a.json', '{"a":null}')).rejects.toThrow('읽을 글이 없습니다');
  });
});

describe('HTML', () => {
  const shell = (script: string) =>
    '<!doctype html><title>기획</title><button>저장</button>' + script;
  it('스크립트에 담긴 자료를 실행하지 않고 읽는다', async () => {
    const { body, gaps } = await read(
      'demo.html',
      shell(`<script>
        window.DEMO = {};
        DEMO.ST = {A:'합의', C:'미확정'}; // 상태 이름
        DEMO.AG = [{id:'1-1', st:'C', "t":'메뉴 검색', a:'임원이 정한다. It\\'s open',},];
        globalThis.hacked = true;
        const SHOWS = [{공연: '겨울의 선율'}].map(draw);
        const won = n => n + '원';
        const view = {title: '화면 문구', open: () => alert('열기')};
      </script>`)
    );
    expect(body).toContain('저장');
    expect(body).toContain('[DEMO.ST] A: 합의 · C: 미확정');
    expect(body).toContain("st: C · t: 메뉴 검색 · a: 임원이 정한다. It's open");
    expect(body).toContain('공연: 겨울의 선율');
    expect(body).not.toContain('화면 문구');
    expect('hacked' in globalThis).toBe(false);
    expect(gaps).toBeUndefined();
  });
  it('JSON으로 담은 자료를 읽고 비밀값은 뺀다', async () => {
    const doc = await read(
      'a.html',
      shell('<script type="application/json">' + JSON.stringify(plan) + '</script>')
    );
    expect(doc.body).toContain('관리자만 가능합니다.');
    expect(JSON.stringify(doc)).not.toContain('secret-value-1234');
  });
  it('자료가 없는 뷰어는 원본을 올리라고 알린다', async () => {
    const { gaps } = await read(
      '읽기용.html',
      shell(
        '<script type="application/json">null</script><script>' +
          'function draw(){ render(state) }\n'.repeat(100) +
          '</script>'
      )
    );
    expect(gaps?.[0]).toContain('원본');
  });
  it('뷰어라도 자료가 담겨 있으면 원본을 다시 달라고 하지 않는다', async () => {
    const { body, gaps } = await read(
      'a.html',
      shell(
        '<script type="application/json">{"합의":"발권은 한 번만"}</script><script>' +
          'function draw(){ render(state) }\n'.repeat(100) +
          '</script>'
      )
    );
    expect(body).toContain('발권은 한 번만');
    expect(gaps).toBeUndefined();
  });
  it('글로 쓴 문서에는 안내를 붙이지 않는다', async () => {
    const { body, gaps } = await read('a.html', '<h1>합의</h1><p>발권은 한 번만</p>');
    expect(body).toBe('합의\n발권은 한 번만');
    expect(gaps).toBeUndefined();
  });
});

it('문서와 엑셀 속 그림 수를 알린다', async () => {
  const make = (name: string, files: Record<string, string>) =>
    new File(
      [zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])))],
      name
    );
  const word = { 'word/document.xml': '<d xmlns:w="w"><w:p><w:t>발권</w:t></w:p></d>' };
  const doc = await readDocument(make('a.docx', { ...word, 'word/media/image1.png': 'x' }));
  expect(doc.gaps).toEqual(['그림 1장을 읽지 않음']);
  expect((await readDocument(make('a.docx', word))).gaps).toBeUndefined();
  expect((await read('a.html', '<p>발권</p><img src="a.png">')).gaps).toEqual([
    '그림 1장을 읽지 않음',
  ]);
});

it('맥에서 자모가 나뉜 파일 이름도 자료 종류를 알아본다', async () => {
  const { name } = await read('발권 기획안.txt'.normalize('NFD'), '내용');
  expect(guessKind(name)).toBe('개발 기획');
});

it('값만 찾기를 켜면 묶음이 줄어드는 만큼만 알린다', () => {
  const rows = Array.from(
    { length: 600 },
    (_, i) => 'key.' + i + '\t문구 이름 ' + i + '\t' + 'name '.repeat(50)
  );
  const table = {
    name: '번역.xlsx',
    kind: '기타' as const,
    body: ['키\t한국어\t영어', ...rows].join('\n'),
  };
  const notes = { name: '회의', kind: '회의록' as const, body: '발권은 한 번만 한다' };
  const saving = lookupSaving([notes, table]);
  expect(saving?.now).toBeGreaterThan(1);
  expect(saving?.then).toBe(1);
  expect(saving?.names).toEqual(['번역.xlsx']);
  expect(lookupSaving([notes])).toBeUndefined();
  expect(lookupSaving([notes, { ...table, lookup: [''] }])).toBeUndefined();
  // 이미 고른 표는 다시 권하지 않는다.
  const other = { ...table, name: '요금.xlsx' };
  expect(lookupSaving([{ ...table, lookup: [''] }, other])?.names).toEqual(['요금.xlsx']);
  // 묶음 수가 그대로면 권하지 않는다.
  const long = { ...notes, body: (notes.body + '\n').repeat(18000) };
  const small = { ...table, body: table.body.split('\n').slice(0, 40).join('\n') };
  expect(sendScope([long, small]).parts).toBeGreaterThan(1);
  expect(lookupSaving([long, small])).toBeUndefined();
});
