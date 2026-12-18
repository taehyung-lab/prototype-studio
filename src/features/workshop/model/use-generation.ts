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
  live: boolean
) {
  const [failed, fail] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(ai: boolean) {
    setBusy(true);
    fail('');
    try {
      const v = ai
        ? await generate(m, feedbackIds, extra)
        : createRevision(m, feedbackIds, extra, kind, live);
      if (await save({ ...m, versions: [...m.versions, v] })) {
        onSaved();
      } else fail('저장에 실패했습니다. 이전 버전은 유지됩니다.');
    } catch {
      fail(
        'AI 생성에 실패했습니다. Codex 로그인과 요청 크기를 확인하고 다시 시도하세요. 이전 버전은 유지됩니다.'
      );
    } finally {
      setBusy(false);
    }
  }
  return { failed, busy, submit };
}
