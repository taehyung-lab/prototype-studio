import { expect, test } from 'vitest';
import type { Box, ViewPicture } from './drawn-view';
import { editPicture } from './edit-picture';

const picture: ViewPicture = {
  width: 1000,
  pieces: [500],
  at: {
    find: { box: [420, 80, 60, 26] },
    add: { box: [700, 80, 60, 26] },
    help: { box: [490, 120, 80, 14] },
    member: { box: [200, 80, 200, 30], name: [160, 85, 30, 14] },
    who: { box: [200, 150, 30, 14] },
    book: { box: [500, 150, 30, 14] },
    back: { box: [790, 184, 60, 26] },
  },
  tables: [
    {
      top: 146,
      rows: [{ top: 176, bottom: 216 }],
      columns: [
        { item: 'who', left: 200, right: 500, pad: 10, center: false },
        { item: 'book', left: 500, right: 800, pad: 0, center: true },
      ],
      controls: [{ item: 'back', boxes: [[790, 8, 60, 26]] }],
    },
  ],
  bars: [],
  menu: [],
  covers: [],
  changed: [],
};
const columns = new Set(['who', 'book', 'note']);
const edit = (texts: string[], ...places: [string, string, string?][]) =>
  editPicture(
    picture,
    texts,
    places.map(([item, after, look = '보통']) => ({ item, after, look })),
    (id) => columns.has(id)
  );

test('글자를 고친 항목만 다시 그리고, 그림에 없는 항목은 넘어간다', () => {
  const next = edit(['find', '없음'])!;
  expect(next.changed).toEqual(['find']);
  expect(next.at).toEqual(picture.at);
  expect(next.covers).toEqual([]);
});
test('옆자리가 비면 그 자리로 옮기고 원래 자리를 덮는다', () => {
  const next = edit([], ['add', 'find', '진한 버튼'])!;
  expect(next.at.add!.box).toEqual([488, 80, 60, 26]);
  expect(next.covers).toEqual([[700, 80, 60, 26]]);
  expect(next.changed).toEqual(['add']);
  expect(next.looks).toEqual({ add: '진한 버튼' });
  expect(next.below).toEqual([]);
});
test('옆자리가 차 있거나 이름표가 딸린 칸이면 바로 아래 줄로 내린다', () => {
  const full = edit([], ['add', 'member'])!;
  expect(full.at.add).toBeUndefined();
  expect(full.below).toEqual(['member']);
  // 칸을 옮기면 이름표가 있던 자리도 비운다.
  const named = edit([], ['member', 'add'])!;
  expect(named.covers).toEqual([picture.at.member!.box, picture.at.member!.name] as Box[]);
  expect(named.at.member).toBeUndefined();
  const narrow = editPicture(
    { ...picture, width: 780 },
    [],
    [{ item: 'find', after: 'add', look: '보통' }],
    () => false
  )!;
  expect(narrow.below).toEqual(['add']);
});
test('자리를 말하지 않으면 모양만 바꾸고, 새 항목은 말한 항목의 아래에 둔다', () => {
  const look = edit([], ['find', '', '흐림'])!;
  expect(look.at).toEqual(picture.at);
  expect(look.looks).toEqual({ find: '흐림' });
  const fresh = edit([], ['new', 'find'])!;
  expect(fresh.below).toEqual(['find']);
  expect(fresh.changed).toEqual([]);
});
test('열은 표의 폭을 지키며 순서를 바꾸거나 사이에 넣는다', () => {
  const swapped = edit([], ['who', 'book'])!.tables[0]!.columns;
  expect(swapped.map((c) => [c.item, c.left, c.right])).toEqual([
    ['book', 200, 500],
    ['who', 500, 800],
  ]);
  const added = edit([], ['note', 'who'])!;
  expect(added.tables[0]!.columns.map((c) => [c.item, c.left, c.right])).toEqual([
    ['who', 200, 425],
    ['note', 425, 575],
    ['book', 575, 800],
  ]);
  expect(added.changed).toEqual(['note']);
  expect(added.at.note).toBeDefined();
});
test('행마다 되풀이되는 버튼을 표 밖으로 옮기는 것은 그림 위에서 나타내지 않는다', () => {
  expect(edit([], ['back', 'find'])).toBeUndefined();
});
