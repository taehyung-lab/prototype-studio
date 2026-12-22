import { useState } from 'react';
import { createRevision, type RequestedItem, type RevisionDraft } from './revision';
import { requireResolved } from './decision';
import type { Meeting, Version } from './meeting';
import { failureOf, useAiJob } from './use-ai-job';
import type { ReadTime } from './use-read-time';

/** 이전 버전과 화면이 같아 새 버전을 만들지 않은 결과. explanation은 AI가 쓴 설명이다. */
export type Unchanged = { base: number; explanation?: string };

/**
 * 시연을 만들어 새 버전으로 저장한다. AI 시연은 서버가 만들고 이전 화면과 비교해 저장까지 한다.
 * 예시 시연은 요청을 기록하려고 만드는 것이라 여기서 바로 저장한다.
 * onSaved에는 화면에서 달라진 것을 확인하지 못한 요청을 넘겨 다음 요청에 남기게 한다.
 */
export function useGeneration(
  m: Meeting,
  save: (meeting: Meeting) => Promise<boolean>,
  onSaved: (left: RequestedItem[]) => void,
  draft: RevisionDraft,
  kind: Version['kind'],
  live: boolean,
  readTime: ReadTime
) {
  const { job, run, cancel } = useAiJob(m.id);
  const [failed, fail] = useState('');
  const [unchanged, setUnchanged] = useState<Unchanged>();
  const [busy, setBusy] = useState(false);
  async function submit(ai: boolean, free = false) {
    setBusy(true);
    fail('');
    setUnchanged(undefined);
    try {
      requireResolved(m.points);
      if (!ai) {
        const v = createRevision(m, draft, kind, live);
        if (await save({ ...m, versions: [...m.versions, v] })) onSaved([]);
        else fail('저장에 실패했습니다. 이전 버전은 유지됩니다.');
        return;
      }
      const ended = await readTime.send((earlier) =>
        run({ kind: 'meeting', meeting: m, steps: ['demo'], draft, free, earlier })
      );
      if (!ended) return;
      if (ended.state === 'canceled') fail('시연 만들기를 취소했습니다. 이전 버전은 유지됩니다.');
      else if (ended.outcome?.type === 'unchanged') setUnchanged(ended.outcome);
      else if (ended.outcome?.type === 'version') onSaved(ended.outcome.left);
      else if (ended.outcome?.type === 'review')
        fail('확인하지 않은 변경 ' + ended.outcome.open + '건을 먼저 선택해 주세요.');
      else throw Error(failureOf(ended));
    } catch (e) {
      fail(
        (ai ? 'AI 생성에 실패했습니다. ' : '시연을 만들지 못했습니다. ') +
          (e instanceof Error ? e.message : '서버 연결을 확인하세요.') +
          ' 이전 버전은 유지됩니다.'
      );
    } finally {
      setBusy(false);
    }
  }
  return { failed, unchanged, busy, submit, job, cancel };
}
