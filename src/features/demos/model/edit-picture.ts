import type { Box, PictureTable, ViewPicture } from './drawn-view';

/** 요청이 말한 자리와 모양. after가 비면 자리는 그대로다. */
export type Place = { item: string; after: string; look: string };

const gap = 8;
const overlaps = (a: Box, b: Box) =>
  a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
const boxesOf = ({ box, value, name }: ViewPicture['at'][string]): Box[] => [
  box,
  ...(value ? [value] : []),
  ...(name ? [name] : []),
];

/** 열을 after의 바로 뒤에 둔다. 표의 폭은 그대로이고, 새 열이면 다른 열을 고르게 좁힌다. */
function placeColumn(table: PictureTable, item: string, after: string): PictureTable {
  const [left, right] = [table.columns[0]!.left, table.columns.at(-1)!.right];
  const known = table.columns.find((c) => c.item === item);
  const share = (right - left) / (table.columns.length + 1);
  const column = known ?? { item, left: 0, right: share, pad: 8, center: false };
  const order = table.columns
    .filter((c) => c.item !== item)
    .flatMap((c) => (c.item === after ? [c, column] : [c]));
  const squeeze = (right - left) / order.reduce((sum, c) => sum + c.right - c.left, 0);
  let x = left;
  return {
    ...table,
    columns: order.map((c) => {
      const width = (c.right - c.left) * squeeze;
      const placed = { ...c, left: x, right: x + width, pad: c.pad * squeeze };
      x += width;
      return placed;
    }),
  };
}

/**
 * 고친 글자와 옮긴 자리를 시안 그림에 반영한다. 그림은 그대로 두고, 달라진 항목만 그 위에 다시 그리게 적는다.
 * 옆자리가 비어 있으면 그 자리로 옮기고, 비어 있지 않으면 바로 아래 새 줄에 둔다.
 * 그림 위에서 나타낼 수 없는 변경이면 undefined이고, 그 화면은 앱이 다시 그린다.
 */
export function editPicture(
  picture: ViewPicture,
  texts: string[],
  places: Place[],
  isColumn: (item: string) => boolean,
  values: string[] = []
): ViewPicture | undefined {
  const next: ViewPicture = {
    ...picture,
    at: { ...picture.at },
    covers: [...picture.covers],
    changed: [...new Set([...picture.changed, ...texts.filter((id) => picture.at[id])])],
    from: { ...picture.from },
    revalued: [...new Set([...(picture.revalued ?? []), ...values])],
    reworded: [...new Set([...(picture.reworded ?? []), ...texts.filter((id) => picture.at[id])])],
    looks: { ...picture.looks },
    below: [...(picture.below ?? [])],
  };
  const tableWith = (id: string) => next.tables.find((t) => t.columns.some((c) => c.item === id));
  const change = (id: string) => {
    next.changed = [...new Set([...next.changed, id])];
  };
  for (const { item, after, look } of places) {
    const at = next.at[item];
    const beside = next.at[after];
    if (at && next.tables.some((t) => t.controls.some((c) => c.item === item)) && beside)
      return undefined;
    if (isColumn(item)) {
      const table = tableWith(after);
      if (!table || (at && tableWith(item) !== table)) {
        if (at && beside) return undefined;
        continue;
      }
      next.at[item] = at ?? { box: beside!.box };
      next.tables = next.tables.map((t) => (t === table ? placeColumn(t, item, after) : t));
      change(item);
      continue;
    }
    if (at) {
      next.looks![item] = look;
      change(item);
    }
    if (!beside || item === after) continue;
    if (at) next.covers.push(...boxesOf(at));
    const [x, y, , h] = beside.box;
    const free: Box | undefined =
      at && !at.name && !at.value
        ? [
            // 그림 조각이 번지지 않게 원래 자리에서 정수만큼만 옮긴다.
            at.box[0] + Math.round(x + beside.box[2] + gap - at.box[0]),
            at.box[1] + Math.round(y + (h - at.box[3]) / 2 - at.box[1]),
            at.box[2],
            at.box[3],
          ]
        : undefined;
    const taken = Object.entries(next.at).some(
      ([id, other]) => id !== item && !!free && boxesOf(other).some((b) => overlaps(free, b))
    );
    const inside =
      !!free &&
      free[0] + free[2] <= picture.width &&
      !next.tables.some(
        (t) => free[1] + free[3] > t.top && free[1] < (t.rows.at(-1)?.bottom ?? t.top)
      );
    if (free && inside && !taken) {
      next.from![item] ??= at!.box;
      next.at[item] = { box: free };
    } else {
      delete next.at[item];
      next.below!.push(after);
    }
  }
  return next;
}
