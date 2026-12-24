import { expect, test } from 'vitest';
import { placeMarks, textList, type Marks, type ReadPicture } from './drawn-view';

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
