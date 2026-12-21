import { z } from 'zod';

/**
 * 로컬 DB(server/workspace.ts)가 회의를 저장하기 전에 확인하는 최소 형태.
 * 저장소는 모양만 확인하고 앱이 만든 값을 지우지 않는다. 그래서 모든 객체를 loose로 두고,
 * 앱이 새 필드(근거 줄, 합의 상태, 직접 포함 등)를 더해도 그대로 남긴다.
 */
export const storedMeeting = z.looseObject({
  id: z.union([z.uuid(), z.enum(['refund', 'signup'])]),
  stamp: z.number().int().positive(),
  title: z.string(),
  date: z.string(),
  summary: z.string(),
  sources: z.array(
    z.looseObject({
      name: z.string(),
      body: z.string(),
      link: z.url({ protocol: /^https?$/ }).optional(),
    })
  ),
  points: z.array(z.looseObject({ id: z.string(), text: z.string() })),
  comments: z.array(z.looseObject({ text: z.string() })),
  versions: z.array(z.looseObject({ notes: z.looseObject({ points: z.array(z.unknown()) }) })),
});
