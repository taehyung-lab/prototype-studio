import { storedMeetings, writeMeeting } from '../api/workspace';
import { get, update } from 'idb-keyval';
import { useRecord } from '@boosterlab/web-kit/record';
import { useList } from '@boosterlab/web-kit/list';
import type { UrlSearch } from '@boosterlab/web-kit/search';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { examples, status, type Meeting } from './meeting';
import { meetingSearch } from './meeting-search';
import { upgradeMeeting } from './requirements';

const key = 'prototype-studio-workshop-1';
export async function meetings() {
  const rows = await storedMeetings();
  if (rows === null) return ((await get<Meeting[]>(key)) ?? examples()).map(upgradeMeeting);
  return [
    ...rows.map(upgradeMeeting),
    ...examples().filter((m) => !rows.some((row) => row.id === m.id)),
  ];
}
export function useStoreMeeting() {
  const client = useQueryClient();
  return async (m: Meeting) => {
    const saved = { ...m, stamp: m.stamp + 1 };
    if ((await writeMeeting(saved)) === null)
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
  const client = useQueryClient();
  const [info, setInfo] = useState('');
  const [shared, sharedSet] = useState(false);
  const [local, setLocal] = useState<Meeting[]>([]);
  async function migrate() {
    try {
      let count = 0;
      for (const m of local) if ((await writeMeeting(m, 'import'))?.saved) count++;
      setInfo(count + '건을 가져왔습니다. 같은 ID의 회의는 덮어쓰지 않았습니다.');
      await client.invalidateQueries({ queryKey: ['workshop-list'] });
    } catch {
      setInfo('가져오기에 실패했습니다. 로컬 서버와 저장 공간을 확인하세요.');
    }
  }
  const list = useList({
    definition: meetingSearch,
    urlSearch,
    navigate,
    rowId: (m: Meeting) => m.id,
    query: (c) => ({
      queryKey: ['workshop-list', c],
      queryFn: async () => {
        const server = await storedMeetings();
        const browser = (await get<Meeting[]>(key)) ?? [];
        sharedSet(server !== null);
        const db = server ?? browser;
        setLocal(browser.filter((m) => m.stamp > 0 && !db.some((d) => d.id === m.id)));
        const rows = [
          ...db,
          ...examples().filter((m) => !db.some((row) => row.id === m.id)),
        ].filter(
          (m) =>
            m.title.toLowerCase().includes((c.keyword ?? '').toLowerCase()) &&
            (!c.phase || status(m) === c.phase)
        );
        return { rows: rows.slice((c.page - 1) * 20, c.page * 20), total: rows.length };
      },
    }),
  });
  return { list, shared, local, migrate, info };
}
