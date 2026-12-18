import { z } from 'zod';

const text = z.string().trim().min(1);
export const minutes = z.object({
  title: text.max(160),
  summary: text,
  tasks: z.string(),
  questions: z.string(),
  points: z.array(text).min(1).max(40),
});

const item = z.object({
  id: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/),
  type: z.enum(['text', 'email', 'date', 'number', 'select', 'check', 'note', 'output', 'button']),
  label: text,
  value: z.string(),
  required: z.boolean(),
  // 연결한 요구사항 키(R1 형식). 관련 요구사항이 없으면 빈 문자열.
  point: z.string().regex(/^(R[1-9]\d*)?$/),
});
export const design = z
  .object({
    summary: text,
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    screens: z
      .array(z.object({ title: text, items: z.array(item).min(1).max(60) }))
      .min(1)
      .max(12),
  })
  .refine(({ screens }) => {
    const ids = new Set<string>();
    const reachable = new Set([1]);
    for (const index of reachable) {
      const screen = screens[index - 1];
      if (!screen) return false;
      for (const control of screen.items) {
        if (control.id === 'total' || control.id === 'count' || ids.has(control.id)) return false;
        ids.add(control.id);
        if (control.type === 'button') {
          if (!/^[1-9]\d*$/.test(control.value)) return false;
          reachable.add(Number(control.value));
        }
      }
    }
    return (
      reachable.size === screens.length &&
      screens.some((s) => s.items.some((i) => !['note', 'output'].includes(i.type)))
    );
  });
export type Design = z.infer<typeof design>;

export const layout = z.object({
  summary: text,
  html: text.max(90000),
  css: z.string().max(35000),
});
export type Layout = z.infer<typeof layout>;
