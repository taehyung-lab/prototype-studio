import { useState } from 'react';
import { today, type Meeting, type Source } from './meeting';
import { failureOf, useAiJob } from './use-ai-job';
import { useReadTime } from './use-read-time';

/**
 * 다음 회의 자료를 같은 회의에 덧붙인다. ai면 서버가 전체 자료로 다시 정리하며 기존 요구사항 키를 유지하고,
 * 분석을 저장할 때 자료도 함께 넣는다. 실패하면 회의는 그대로이고 자료는 멈춘 작업에 남는다.
 */
export function useAppendSource(
  m: Meeting,
  save: (next: Meeting) => Promise<boolean>,
  done: () => void
) {
  const { job, run, cancel, discard } = useAiJob(m.id);
  const readTime = useReadTime();
  const [busy, setBusy] = useState(false);
  const [failed, fail] = useState('');
  async function append(added: Source[], ai: boolean, onlyChanged: boolean) {
    if (!added.length) return fail('덧붙일 내용이나 파일을 넣으세요.');
    setBusy(true);
    fail('');
    const dated = added.map((s) => ({ ...s, added: today() }));
    try {
      if (!ai) {
        // 같은 자료로 멈춘 작업이 남아 있으면 나중에 이어 할 때 두 번 들어간다.
        await discard();
        if (await save({ ...m, sources: [...m.sources, ...dated] })) done();
        else fail('저장하지 못했습니다. 새로고침 후 다시 시도하세요.');
        return;
      }
      const ended = await readTime.send((earlier) =>
        run({
          kind: 'meeting',
          meeting: m,
          steps: ['analysis'],
          added: dated,
          earlier,
          ...(onlyChanged && { read: 'changed' }),
        })
      );
      if (!ended) return;
      if (ended.state === 'done') done();
      else throw Error(failureOf(ended) || '사용자가 취소했습니다.');
    } catch (e) {
      fail(
        (ai ? 'AI 정리에 실패했습니다. ' : '') +
          (e instanceof Error ? e.message : '') +
          ' 자료는 추가하지 않았습니다.' +
          (ai ? ' AI 선택을 해제하면 자료만 덧붙입니다.' : '')
      );
    } finally {
      setBusy(false);
    }
  }
  return { busy, failed, fail, append, job, cancel, readTime };
}
