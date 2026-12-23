import { expect, it } from 'vitest';
import { slices } from './slices';

it('긴 그림은 빈틈이나 겹침 없이 끝까지 나눈다', () => {
  expect(slices(2600)).toEqual([{ top: 0, height: 2600 }]);
  for (const height of [2601, 4800, 7201]) {
    const parts = slices(height);
    expect(parts.reduce((end, p) => (expect(p.top).toBe(end), p.top + p.height), 0)).toBe(height);
    expect(parts.every((p) => p.height > 0 && p.height <= 2400)).toBe(true);
  }
});
