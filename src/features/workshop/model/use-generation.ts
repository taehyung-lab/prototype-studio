import { useState } from 'react';
import { generate } from '../api/ai';
import { createRevision } from './revision';
import type { Meeting, Version } from './meeting';
export function useGeneration(
  m: Meeting,
  save: (meeting: Meeting) => Promise<boolean>,
  onSaved: () => void,
  feedbackIds: string[],
  extra: string,
  kind: Version['kind'],
  live: boolean,
  checkIds: string[]
) {
  const [failed, fail] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(ai: boolean, free = false) {
    setBusy(true);
    fail('');
    try {
      const v = ai
        ? await generate(m, feedbackIds, extra, free, checkIds)
        : createRevision(m, feedbackIds, extra, kind, live);
      if (await save({ ...m, versions: [...m.versions, v] })) {
        onSaved();
      } else fail('저장에 실패했습니다. 이전 버전은 유지됩니다.');
    } catch (e) {
      fail(
        'AI 생성에 실패했습니다. ' +
          (e instanceof Error ? e.message : '서버 연결을 확인하세요.') +
          ' 이전 버전은 유지됩니다.'
      );
    } finally {
      setBusy(false);
    }
  }
  return { failed, busy, submit };
}
