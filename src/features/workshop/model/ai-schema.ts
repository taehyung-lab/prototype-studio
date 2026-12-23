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
        /** 합치기에서 이 항목에 합친 묶음 항목의 번호(예: 2-1). 묶음이 하나면 비어 있다. */
        from: z.array(z.string().max(12)).max(150).optional(),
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
 * 묶음 하나나 새로 더한 자료에는 다룰 항목이 없을 수 있다. 1개 이상을 요구하면 AI가 없는 항목을 지어내야 하므로
 * 전체를 정리한 결과에만 요구한다. 서버의 응답 형식과 앱의 검증이 같은 기준을 쓴다.
 */
export const mayBeEmpty = (input: unknown) => {
  const { partial, previous } = input as { partial?: boolean; previous?: unknown };
  return !!partial || !!previous;
};
/** note는 앱이 합치기를 대조하며 남기는 말로 AI가 쓰지 않는다. */
export type MinutesResult = Omit<z.infer<typeof minutes>, 'points'> & {
  points: (z.infer<typeof minutes>['points'][number] & { note?: string })[];
};
export const minutesSection = minutes.extend({
  points: z.array(minutes.shape.points.element).max(150),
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

// 목록·검색·등록처럼 자료를 다루는 업무 화면. AI는 열, 가상 자료와 규칙만 정하고 동작은 앱의 고정 코드가 맡는다.
const partId = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,30}$/);
const pointIds = z.array(z.string().regex(/^R[1-9]\d*$/)).max(12);
const workTable = z.object({
  id: partId,
  title: text.max(40),
  columns: z
    .array(
      z.object({
        id: partId,
        label: text.max(30),
        // auto는 등록할 때 앱이 다음 번호를 붙이는 열이다.
        type: z.enum(['text', 'number', 'date', 'select', 'auto']),
        options: z.array(text.max(40)).max(30),
        required: z.boolean(),
        /** 목록에 보일지. 아니면 상세에만 보인다. */
        list: z.boolean(),
      })
    )
    .min(2)
    .max(12),
  /** 행마다 columns 순서대로 적은 값. */
  rows: z
    .array(z.array(z.string().max(120)).min(1).max(12))
    .min(1)
    .max(60),
  /** 목록과 상세 자체가 보여 주는 요구사항. */
  points: pointIds,
  search: z
    .object({
      columns: z.array(partId).min(1).max(8),
      /** 검색 조건을 고르지 않으면 조회하지 않는다. */
      required: z.boolean(),
      match: z.enum(['부분', '일치']),
      /** 세미콜론으로 나눈 검색어 중 하나라도 맞으면 찾는다. */
      multiple: z.boolean(),
      empty: text.max(120),
      points: pointIds,
    })
    .nullable(),
  register: z.object({ label: text.max(30), points: pointIds }).nullable(),
  /** columns의 값이 모두 같은 행을 하나만 허용한다. */
  unique: z
    .array(
      z.object({
        columns: z.array(partId).min(1).max(6),
        message: text.max(160),
        /** 합의하지 않은 정책을 가정한 것인지. */
        assumed: z.boolean(),
        points: pointIds,
      })
    )
    .max(5),
});
export type WorkTable = z.infer<typeof workTable>;
const work = z.object({
  /** 화면을 옮겨도 유지하는 공통 선택. 앞의 선택에 따라 다음 선택지가 좁혀진다. */
  context: z.array(z.object({ column: partId, label: text.max(20) })).max(3),
  contextPoints: pointIds,
  tables: z.array(workTable).min(1).max(10),
});
export type Work = z.infer<typeof work>;

/** work와 unsupported가 생기기 전에 저장한 시연에는 두 값이 없다. */
export const layout = z.object({
  summary: text,
  html: text.max(90000),
  css: z.string().max(35000),
  work: work.nullable().optional(),
  /** 지금 계약으로 동작시킬 수 없어 화면에서 조작할 수 없는 요구사항. */
  unsupported: z
    .array(z.object({ point: z.string().regex(/^R[1-9]\d*$/), note: text.max(200) }))
    .max(150)
    .optional(),
});
export type Layout = z.infer<typeof layout>;
const { summary, work: _work, ...screen } = layout.required().shape;
/**
 * AI에 요구하는 형식. Codex는 모든 값이 필수인 형식만 받고 적힌 순서대로 답한다.
 * 목록 자료(work)를 먼저 정해야 화면(html)에 자료 없는 목록 자리를 놓지 않는다.
 */
export const layoutResponse = z.object({
  summary,
  work: work.extend({ tables: z.array(workTable.required()).min(1).max(10) }).nullable(),
  ...screen,
});
