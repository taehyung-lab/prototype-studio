import type { FormFileValue } from '@boosterlab/web-kit/form';
import { z } from 'zod';

export interface MeetingRow {
  id: string;
  author: string;
  title: string;
  meetingDate: string;
  status: 'queued' | 'running' | 'failed' | 'done';
}
export interface Meeting extends MeetingRow {
  notes: string | null;
  reference: string | null;
  link: string | null;
  fileName: string | null;
  fileBody: string | null;
}
export const meetingSchema = z
  .object({
    title: z.string().trim().min(1, '회의 제목을 입력하세요.').max(160),
    meetingDate: z.iso.date('회의 날짜를 확인하세요.'),
    notes: z.string().max(100000),
    reference: z.string().max(100000),
    link: z.union([z.literal(''), z.url({ protocol: /^https?$/ }).max(2048)]),
    file: z.custom<FormFileValue>(
      (v) =>
        !!v &&
        typeof v === 'object' &&
        'kind' in v &&
        (v.kind === 'empty' ||
          (v.kind === 'selected' &&
            'file' in v &&
            v.file instanceof File &&
            /\.(txt|md)$/i.test(v.file.name) &&
            v.file.size <= 100000 &&
            v.file.size > 0)),
      '100KB 이하의 TXT 또는 MD 파일을 선택하세요.'
    ),
  })
  .refine((x) => x.notes.trim() || x.reference.trim() || x.file.kind === 'selected', {
    path: ['notes'],
    message: '회의 내용, 참고 문서 본문 또는 파일이 필요합니다.',
  });
export type MeetingInput = z.input<typeof meetingSchema>;
export type Registration = Omit<MeetingInput, 'file'> & {
  requestId: string;
  file: null | { name: string; body: string };
};
