import { useState } from 'react';
import type { EarlierStep } from './ai-job';

/**
 * 파일과 링크를 읽느라 기다린 시간의 합. 다시 읽기와 실패한 읽기도 센다. 이름과 주소는 담지 않는다.
 * send는 이 시간을 AI 작업에 한 번만 넘긴다. 작업을 맡기지 못했으면 다음 시도에 다시 넘긴다.
 */
export function useReadTime(initial = 0) {
  const [readMs, setReadMs] = useState(initial);
  const add = (ms: number) => setReadMs((prev) => prev + ms);
  async function send<T>(run: (earlier: EarlierStep[]) => Promise<T>) {
    const ms = readMs;
    setReadMs(0);
    try {
      return await run(ms ? [{ step: 'read', ms }] : []);
    } catch (e) {
      add(ms);
      throw e;
    }
  }
  return { readMs, add, send };
}
export type ReadTime = ReturnType<typeof useReadTime>;
