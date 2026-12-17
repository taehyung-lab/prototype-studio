import { get, update } from 'idb-keyval';
import { useRecord } from '@boosterlab/web-kit/record';
import { useList } from '@boosterlab/web-kit/list';
import type { UrlSearch } from '@boosterlab/web-kit/search';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { examples, status, type Meeting } from './meeting';
import { meetingSearch } from './meeting-search';

const key = 'prototype-studio-workshop-1';
export async function meetings() {
  return (await get<Meeting[]>(key)) ?? examples();
}
export function useStoreMeeting() {
  const client = useQueryClient();
  return async (m: Meeting) => {
    const saved = { ...m, stamp: m.stamp + 1 };
    await update<Meeting[]>(key, (current) => {
      const rows = current ?? examples();
      const existing = rows.find((r) => r.id === m.id);
      if ((existing?.stamp ?? 0) !== m.stamp)
        throw Error('다른 탭에서 변경했습니다. 새로고침 후 다시 시도하세요.');
      return [saved, ...rows.filter((r) => r.id !== m.id)];
    });
    client.setQueryData(['workshop', saved.id], saved);
    await client.invalidateQueries({ queryKey: ['workshop-list'] });
    return saved;
  };
}
export function useMeeting(id: string) {
  const storeMeeting = useStoreMeeting();
  const [error, setError] = useState('');
  const queryKey = ['workshop', id];
  const state = useRecord(
    { queryKey, queryFn: async () => (await meetings()).find((r) => r.id === id) ?? null },
    id
  );
  async function save(m: Meeting) {
    try {
      await storeMeeting(m);
      setError('');
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장 공간을 확인하세요.');
      return false;
    }
  }
  return { state, save, error };
}
export function useMeetings(
  urlSearch: UrlSearch,
  navigate: (next: UrlSearch, options: { replace: boolean }) => void
) {
  return useList({
    definition: meetingSearch,
    urlSearch,
    navigate,
    rowId: (m: Meeting) => m.id,
    query: (c) => ({
      queryKey: ['workshop-list', c],
      queryFn: async () => {
        const rows = (await meetings()).filter(
          (m) =>
            m.title.toLowerCase().includes((c.keyword ?? '').toLowerCase()) &&
            (!c.phase || status(m) === c.phase)
        );
        return { rows: rows.slice((c.page - 1) * 20, c.page * 20), total: rows.length };
      },
    }),
  });
}
