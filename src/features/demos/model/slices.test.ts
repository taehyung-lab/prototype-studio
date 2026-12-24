import { expect, it } from 'vitest';
import { closeups, slices } from './slices';

it('긴 그림은 빈틈이나 겹침 없이 끝까지 나눈다', () => {
  expect(slices(2600)).toEqual([{ top: 0, height: 2600 }]);
  for (const height of [2601, 4800, 7201]) {
    const parts = slices(height);
    expect(parts.reduce((end, p) => (expect(p.top).toBe(end), p.top + p.height), 0)).toBe(height);
    expect(parts.every((p) => p.height > 0 && p.height <= 2400)).toBe(true);
  }
});
it('크게 볼 조각은 그림 전체를 덮고, 이웃과 겹치고, 그림 밖으로 나가지 않는다', () => {
  for (const [w, h] of [
    [1440, 1024],
    [1440, 2473],
    [375, 812],
    [300, 100],
  ] as const) {
    const parts = closeups(w, h);
    for (const p of parts) {
      expect(p.left >= 0 && p.top >= 0 && p.left + p.width <= w && p.top + p.height <= h).toBe(
        true
      );
      expect(p.width <= 760 && p.height <= 640).toBe(true);
    }
    // 어디를 짚어도 가장자리에 잘리지 않고 들어 있는 조각이 있다.
    for (let x = 0; x + 30 <= w; x += 30)
      for (let y = 0; y + 20 <= h; y += 20)
        expect(
          parts.some(
            (p) =>
              p.left <= x && x + 30 <= p.left + p.width && p.top <= y && y + 20 <= p.top + p.height
          )
        ).toBe(true);
  }
  expect(closeups(1440, 1024)).toHaveLength(4);
  expect(closeups(375, 600)).toHaveLength(1);
});
