import { z } from 'zod';
import { agreementStates, planStates } from './agreement';

const text = z.string().trim().min(1);
// refs는 'S2:14' 형식의 원문 줄 번호다. 형식이 틀린 근거는 앱이 '근거 확인 안 됨'으로 처리한다.
export const developmentScope = z.enum(['반영', '제외', '보류', '결정 필요']);
const refs = z.array(z.string()).max(12);
export const minutes = z.object({
  title: text.max(160),
  summary: text,
  tasks: z.string(),
  questions: z.string(),
  points: z
    .array(
      z.object({
        id: z.string().regex(/^(R[1-9]\d*)?$/),
        text,
        scope: developmentScope.optional(),
        quote: z.string().max(160).optional(),
        conflict: z.string().max(300).optional(),
        refs,
        status: z.enum(agreementStates),
        // 다음에 이 항목을 정하거나 처리할 팀. 없으면 빈 문자열.
        owner: z.string().max(40),
        // 개발 기획 자료와의 대조. 개발 기획 자료가 없으면 state는 빈 문자열.
        plan: z.object({ state: z.enum([...planStates, '']), note: z.string().max(400), refs }),
      })
    )
    .min(1)
    .max(150),
  teams: z
    .array(z.object({ team: text.max(40), items: z.array(z.object({ text, refs })).max(30) }))
    .max(20),
});

/**
 * 회의 등록의 빠른 초안. 사용자가 '이렇게 정리할까요?' 창에서 고친 뒤 확인하면
 * 이 안건을 기존 요구사항(existing)으로 넘겨 minutes가 자세히 정리한다.
 */
export const agenda = z.object({
  title: text.max(160),
  summary: z.string().max(1000),
  items: z
    .array(
      z.object({
        text: text.max(400),
        status: z.enum(agreementStates),
        scope: developmentScope.optional(),
      })
    )
    .max(10),
});
export type Agenda = z.infer<typeof agenda>;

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
      .max(60),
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

/** AI 실행 제한 시간(밀리초). 회의 정리는 여러 회차 자료를 한 번에 읽어 오래 걸린다. 서버 제한과 화면 안내가 함께 쓴다. */
export const timeLimits = { agenda: 180000, minutes: 600000, design: 180000, layout: 180000 };
