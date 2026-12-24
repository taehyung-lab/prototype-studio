import { expect, test } from 'vitest';
import { placeMarks, readMarks, textList, type Marks, type ReadPicture } from './drawn-view';

/** 도서 대출 목록. 프로그램이 읽은 글자와 자리다. */
const text = (words: string, x: number, y: number, w = words.length * 10) => ({
  text: words,
  box: [x, y, w, 14] as [number, number, number, number],
  words: words.split(' ').map((part, i, all) => ({
    text: part,
    x: x + (w / all.length) * i,
    w: w / all.length - 4,
  })),
});
const read: ReadPicture = {
  width: 1000,
  pieces: [500],
  texts: [
    text('대출 목록', 200, 20),
    text('회원', 200, 60),
    text('이름으로 찾기', 210, 84),
    text('찾기', 420, 84),
    text('회원', 210, 150),
    text('도서', 500, 150),
    text('한서점', 210, 190),
    text('제목: 바다', 500, 184),
    text('번호: B1', 500, 200),
    // 이웃한 두 칸이 한 줄로 읽혔다.
    text('윤책방 제목:숲', 210, 230, 600),
    text('총 2건', 200, 270),
    text('대출', 20, 100),
    text('반납', 800, 190),
    text('반납', 800, 230),
  ],
};
const control = (over: Partial<Marks['controls'][number]>): Marks['controls'][number] => ({
  kind: '버튼',
  name: [],
  value: [],
  label: '',
  hint: false,
  on: false,
  every: false,
  box: [],
  ...over,
});
const marks: Marks = {
  popup: false,
  menu: [11],
  skip: [],
  titles: [[0]],
  pairs: [],
  sample: [10],
  controls: [
    control({ kind: '입력칸', name: [1], value: [2], hint: true, box: [200, 78, 200, 26] }),
    // 상자가 글자를 벗어났다.
    control({ name: [3], box: [700, 300, 50, 26] }),
    control({ kind: '체크박스', box: [170, 188, 16, 16] }),
    control({ kind: '체크박스', on: true, box: [170, 228, 16, 16] }),
    control({ name: [12], box: [790, 184, 60, 26] }),
    control({ name: [13], box: [790, 224, 60, 26] }),
    control({ name: [99], box: [2000, 0, 10, 10] }),
  ],
  tables: [
    {
      columns: [
        { name: [4], label: '', left: 200, right: 480 },
        { name: [5], label: '', left: 490, right: 860 },
      ],
      rows: [
        { top: 176, bottom: 214 },
        { top: 218, bottom: 254 },
      ],
    },
  ],
  bars: [],
  fixes: [{ n: 10, text: '총 2건' }],
};
const { items, layout } = placeMarks('a1i1', read, marks, 1);
const picture = layout.picture!;
const named = (kind: string, name: string) =>
  items.find((x) => x.kind === kind && x.text === name)!;

test('번호를 항목으로 바꾸고 고르지 않은 글자는 읽는 글로 남긴다', () => {
  expect(items.map((x) => x.kind + ' ' + x.text)).toEqual([
    '제목 대출 목록',
    '입력칸 회원',
    '버튼 찾기',
    '체크박스 [체크박스]',
    '버튼 반납',
    '표의 열 회원',
    '표의 열 도서',
    '글 총 2건',
  ]);
  expect(named('입력칸', '회원').value).toBe('이름으로 찾기');
  expect(named('글', '총 2건').sample).toBe(true);
  expect(picture.menu.map((m) => m.text)).toEqual(['대출']);
});
test('표의 값은 자리로 행과 열에 넣고, 한 줄로 읽힌 이웃 칸은 나눈다', () => {
  expect(named('표의 열', '회원').rows).toEqual(['한서점', '윤책방']);
  expect(named('표의 열', '도서').rows).toEqual(['제목: 바다\n번호: B1', '제목:숲']);
});
test('행마다 되풀이되는 버튼과 체크박스는 한 항목이고 행마다 자리를 둔다', () => {
  const [table] = picture.tables;
  expect(table!.controls.map((c) => c.boxes.map((b) => b && [b[0], Math.round(b[1])]))).toEqual([
    [
      [170, 12],
      [170, 12],
    ],
    [
      [790, 8],
      [790, 8],
    ],
  ]);
});
test('상자가 자기 글자를 벗어났으면 글자의 자리를 쓰고, 그림 밖의 항목은 버린다', () => {
  expect(picture.at[named('버튼', '찾기').id]!.box).toEqual([420, 84, 20, 14]);
  expect(picture.at[named('입력칸', '회원').id]!.box).toEqual([200, 78, 200, 26]);
});
test('AI가 보는 그림의 배율이 달라도 자리는 시안의 크기로 돌아온다', () => {
  const half = (n: number) => n / 2;
  const small: Marks = {
    ...marks,
    controls: marks.controls.map((c) => ({ ...c, box: c.box.map(half) })),
    tables: marks.tables.map((t) => ({
      columns: t.columns.map((c) => ({ ...c, left: half(c.left), right: half(c.right) })),
      rows: t.rows.map((r) => ({ top: half(r.top), bottom: half(r.bottom) })),
    })),
  };
  expect(placeMarks('a1i1', read, small, 0.5)).toEqual({ items, layout });
  expect(textList(read, 0.5).split('\n')[0]).toBe('0 대출 목록 [100,10,25,7]');
});

test('한 줄씩 짧게 적은 답을 풀고, 형식이 틀린 줄은 버린다', () => {
  const read = readMarks({
    popup: true,
    menu: '1-3, 7',
    skip: '',
    sample: '글자',
    titles: ['0'],
    pairs: ['4;5,6'],
    controls: [
      '입력칸;5;6;40,20,200,30;안내;',
      '체크박스;;;10,20,16,16;켜짐모든행;[체크]',
      '그림;1;;1,1,1,1;;',
    ],
    tables: [{ columns: ['4;200;480;', ';480;600;관리'], rows: ['176;214'] }],
    bars: ['0,10,100,30;200'],
    fixes: ['3;예매;완료', '모름'],
  });
  expect(read).toMatchObject({ popup: true, menu: [1, 2, 3, 7], sample: [], titles: [[0]] });
  expect(read.pairs).toEqual([{ name: [4], value: [5, 6] }]);
  expect(read.controls).toEqual([
    {
      kind: '입력칸',
      name: [5],
      value: [6],
      label: '',
      hint: true,
      on: false,
      every: false,
      box: [40, 20, 200, 30],
    },
    {
      kind: '체크박스',
      name: [],
      value: [],
      label: '[체크]',
      hint: false,
      on: true,
      every: true,
      box: [10, 20, 16, 16],
    },
  ]);
  expect(read.tables[0]!.columns[1]).toEqual({ name: [], label: '관리', left: 480, right: 600 });
  expect(read.bars).toEqual([{ box: [0, 10, 100, 30], until: 200 }]);
  expect(read.fixes).toEqual([{ n: 3, text: '예매;완료' }]);
});
test('모든 행에 되풀이되는 버튼은 첫 행만 적어도 행마다 놓이고, 다른 행의 글자가 칸의 값이 되지 않는다', () => {
  const once = { ...marks, controls: marks.controls.filter((c) => !c.name.includes(13)) };
  once.controls = once.controls.map((c) => (c.name.includes(12) ? { ...c, every: true } : c));
  const placed = placeMarks('a1i1', read, once, 1);
  const button = placed.items.find((x) => x.text === '반납')!;
  const table = placed.layout.picture!.tables[0]!;
  expect(table.controls.find((c) => c.item === button.id)!.boxes.map((b) => b?.[1])).toEqual([
    8, 8,
  ]);
  expect(placed.items.find((x) => x.text === '도서')!.rows![1]).not.toContain('반납');
});

test('칸 밖에 적힌 이름표의 자리를 남기고, 상자 안에 적힌 이름은 따로 남기지 않는다', () => {
  const { items, layout } = placeMarks('a1i1', read, marks, 1);
  const at = (text: string) => layout.picture!.at[items.find((x) => x.text === text)!.id]!;
  expect(at('회원').name).toEqual(read.texts[1]!.box);
  expect(at('찾기').name).toBeUndefined();
});

test('표 안의 적는 칸은 행마다 따로 두고, 되풀이된다고만 적어도 행마다 자기 값을 갖는다', () => {
  const box: [number, number, number, number] = [505, 180, 200, 30];
  const field = control({ kind: '입력칸', value: [7, 8], every: true, box });
  const allowed = control({ kind: '체크박스', name: [12], on: true, box: [790, 184, 60, 26] });
  const denied = control({ kind: '체크박스', name: [13], box: [790, 224, 60, 26] });
  const words = {
    ...read,
    texts: [...read.texts.slice(0, 9), text('숲', 510, 230), ...read.texts.slice(10)],
  };
  const placed = placeMarks('a1i1', words, { ...marks, controls: [field, allowed, denied] }, 1);
  const table = placed.layout.picture!.tables[0]!;
  const fields = placed.items.filter((x) => x.kind === '입력칸');
  // 이름이 적혀 있지 않은 칸은 그 열의 이름으로 부른다.
  expect(fields.map((x) => [x.text, x.value])).toEqual([
    ['도서', '제목: 바다\n번호: B1'],
    ['도서', '숲'],
  ]);
  expect(
    fields.map((x) => table.controls.find((c) => c.item === x.id)!.boxes.map(Boolean))
  ).toEqual([
    [true, false],
    [false, true],
  ]);
  const checks = placed.items.filter((x) => x.kind === '체크박스');
  expect(checks.map((x) => x.value)).toEqual(['체크됨', '']);
  expect(checks).toHaveLength(2);
});
test('행을 고르는 체크박스는 시안에 체크된 행을 기억한다', () => {
  expect(picture.tables[0]!.controls.map((c) => c.on)).toEqual([[false, true], undefined]);
});
test('한 이름에 칸이 둘이면 둘 다 그 이름을 갖는다', () => {
  const pair = [200, 320].map((x) => control({ kind: '입력칸', name: [1], box: [x, 78, 100, 26] }));
  const placed = placeMarks('a1i1', read, { ...marks, controls: pair }, 1);
  expect(placed.items.filter((x) => x.kind === '입력칸').map((x) => x.text)).toEqual([
    '회원',
    '회원',
  ]);
});
