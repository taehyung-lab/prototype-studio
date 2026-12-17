import { queryOptions, useMutation } from '@tanstack/react-query';
import type { WriteMeta } from '@boosterlab/web-kit/query';
import type { ListPage } from '@boosterlab/web-kit/list';
import { http } from '@/runtime/web-kit';
import type { Meeting, MeetingRow, Registration } from '../model/meeting';

const url = '/api/meetings';
const lists = ['meetings', 'list'] as const;
export const accountQuery = queryOptions({
  queryKey: ['account'],
  queryFn: ({ signal }) => http.requestData<{ role: string }>({ url: '/api/auth/me', signal }),
  staleTime: 0,
});
export function meetingsQuery(keyword: string | undefined, page: number) {
  return queryOptions({
    queryKey: [...lists, keyword, page],
    queryFn: ({ signal }) =>
      http.requestData<ListPage<MeetingRow>>({ url, params: { keyword, page }, signal }),
  });
}
export function meetingQuery(id: string) {
  return queryOptions({
    queryKey: ['meetings', 'detail', id],
    queryFn: ({ signal }) =>
      http.requestData<Meeting>({ url: url + '/' + encodeURIComponent(id), signal }),
  });
}
export function useRegisterMeeting() {
  return useMutation({
    mutationFn: (data: Registration) =>
      http.requestData<{ id: string }>({ url, method: 'POST', data }),
    meta: { invalidates: [lists] } satisfies WriteMeta,
  });
}
