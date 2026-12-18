import { useState } from 'react';
import { summarize } from '../api/ai';
import { today, type Meeting, type Source } from './meeting';

/**
 * 다음 회의 자료를 같은 회의에 덧붙인다. ai면 전체 자료로 다시 정리하며 기존 요구사항 키를 유지하고,
 * 정리가 바뀌었으므로 회의 정리 수정본(revision)을 올린다. 실패하면 아무것도 저장하지 않는다.
 */
export function useAppendSource(
  m: Meeting,
  save: (next: Meeting) => Promise<boolean>,
  done: () => void
) {
  const [busy, setBusy] = useState(false);
  const [failed, fail] = useState('');
  async function append(added: Source[], ai: boolean) {
    if (!added.length) return fail('덧붙일 내용이나 파일을 넣으세요.');
    setBusy(true);
    fail('');
    try {
      const dated = added.map((s) => ({ ...s, added: today() }));
      let next: Meeting = { ...m, sources: [...m.sources, ...dated] };
      if (ai) next = { ...(await summarize(next, m.title, true)), revision: m.revision + 1 };
      if (await save(next)) done();
      else fail('저장하지 못했습니다. 새로고침 후 다시 시도하세요.');
    } catch (e) {
      fail(
        'AI 정리에 실패했습니다. ' +
          (e instanceof Error ? e.message : '') +
          ' 자료는 추가하지 않았습니다. AI 선택을 해제하면 자료만 덧붙입니다.'
      );
    } finally {
      setBusy(false);
    }
  }
  return { busy, failed, fail, append };
}
