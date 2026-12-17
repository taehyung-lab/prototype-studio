import { defineSearch } from '@boosterlab/web-kit/search';
import { z } from 'zod';
export const meetingSearch = defineSearch({
  fields: {
    keyword: { schema: z.string().trim().min(1).max(160), default: undefined },
    phase: {
      schema: z.enum(['시연 가능', '정리 완료', '수정됨', '내용 필요']),
      default: undefined,
    },
    page: { schema: z.number().int().min(1).max(1000000), default: 1 },
    pageSize: { schema: z.literal(20), default: 20 },
    sort: { schema: z.literal('createdAt'), default: 'createdAt' },
    order: { schema: z.literal('desc'), default: 'desc' },
  },
  view: { size: 'pageSize' },
});
