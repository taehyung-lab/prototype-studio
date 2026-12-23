import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  cancelDemo,
  changeDemo,
  createDemo,
  keepNote,
  listDemos,
  readDemoHtml,
  readOriginals,
  retryDemo,
  viewDemo,
} from '../api/demos';
import { demoAddress } from './demo-address';
import type { ChangeRequest, DemoSummary } from './demo';
import type { DemoMaterial } from './materials';

const working = (d?: DemoSummary) => d?.work?.state === 'running';
export const useDemoList = () =>
  useQuery({
    queryKey: ['demos'],
    queryFn: listDemos,
    refetchInterval: ({ state }) => (state.data?.some(working) ? 3000 : false),
  });
export const useCreateDemo = () =>
  useMutation({
    mutationFn: async ({
      title,
      collect,
    }: {
      title: string;
      collect: () => Promise<DemoMaterial[]>;
    }) => {
      const materials = await collect();
      return createDemo(title.trim() || materials[0]!.name.replace(/\.\w+$/, ''), materials);
    },
  });
/** 시연 하나와 그 시연에 할 수 있는 일. 작업하는 동안 진행을 다시 읽는다. */
export function useDemo(id: string) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['demos', id],
    queryFn: () => viewDemo(id),
    refetchInterval: ({ state }) => (working(state.data) ? 2000 : false),
  });
  const refresh = () => client.invalidateQueries({ queryKey: ['demos', id] });
  const change = useMutation({
    mutationFn: async ({
      collect,
      ...request
    }: ChangeRequest & { collect?: () => Promise<DemoMaterial[]> }) =>
      changeDemo(id, { ...request, ...(collect && { materials: await collect() }) }),
    onSettled: refresh,
  });
  const run = useMutation({
    mutationFn: (what: 'retry' | 'cancel' | { answer: string } | { keep: string }) =>
      what === 'retry'
        ? retryDemo(id)
        : what === 'cancel'
          ? cancelDemo(id)
          : 'answer' in what
            ? retryDemo(id, what.answer)
            : keepNote(id, what.keep),
    onSettled: refresh,
  });
  const file = useMutation({
    mutationFn: (version: number) => readDemoHtml(demoAddress(id, version)),
  });
  const originals = useMutation({ mutationFn: (refs: string[]) => readOriginals(id, refs) });
  return { query, change, run, file, originals };
}
