import { useEffect, useRef, useState } from 'react';
import { Button } from '@/shared/ui/button';
import type { JobRow, JobView } from '../model/ai-job';
import { timeText } from '../model/work-times';
import { WorkTimes } from './WorkTimes';

const cancelLabels: Record<string, string> = {
  draft: '초안 만들기 취소',
  analysis: '분석 취소',
  demo: '시연 만들기 취소',
};
/**
 * 오래 걸리는 작업의 완료·진행·대기 단계와 경과 시간. 남은 시간은 알 수 없어 추정하지 않는다.
 * before는 서버에 맡기기 전에 이 화면이 하는 일이다. job이 없으면 아직 그 일을 하는 중이다.
 */
export function WorkProgress({
  job,
  before,
  cancel,
}: {
  job?: JobView;
  before?: string;
  cancel: () => void;
}) {
  const [now, tick] = useState(() => Date.now());
  // 서버와 화면의 시계가 다를 수 있어, 서버가 준 경과 시간에 받은 뒤 흐른 시간만 더한다.
  const [origin, setOrigin] = useState({ id: '', at: now });
  if (job && origin.id !== job.id) setOrigin({ id: job.id, at: now - job.elapsedMs });
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // 긴 창에서도 누른 직후 진행이 보이게 한다.
    root.current?.scrollIntoView({ block: 'nearest' });
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const first: JobRow[] = before
    ? [{ key: 'before', label: before, state: job ? 'done' : 'now' }]
    : [];
  const rows = [...first, ...(job?.rows ?? [])];
  const current = rows.find((r) => r.state === 'now');
  const names = {
    wait: '대기',
    now: job?.state === 'queued' ? '순서 대기' : '진행 중',
    done: '완료',
  };
  return (
    <div className="work-progress" ref={root}>
      <ol className="steps" aria-label="진행 단계">
        {rows.map((row) => (
          <li
            key={row.key}
            aria-current={row.state === 'now' ? 'step' : undefined}
            data-state={row.state}
          >
            <span className="grow">{row.label}</span>
            <span>
              {names[row.state]}
              {row.state === 'done' && row.ms !== undefined && ' · ' + timeText(row.ms)}
            </span>
          </li>
        ))}
      </ol>
      <p className="sr-only" role="status">
        {current?.label} {names.now}
      </p>
      {job?.state === 'queued' && job.ahead > 0 && (
        <p>먼저 접수한 AI 요청 {job.ahead}건이 끝나면 시작합니다.</p>
      )}
      <div className="tools line">
        <span>경과 {timeText(now - origin.at)}</span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!current?.cancelable}
          onClick={cancel}
        >
          {
            cancelLabels[
              job?.kind === 'draft' ? 'draft' : current?.key === 'demo' ? 'demo' : 'analysis'
            ]
          }
        </Button>
      </div>
      {job && <WorkTimes job={job} />}
      {job && (
        <p>
          창을 닫거나 새로고침해도 서버가 계속합니다.{' '}
          {job.saves === 'server'
            ? '끝나면 회의에 저장하고, 서버가 다시 시작되면 멈춘 곳부터 이어 할 수 있습니다.'
            : '결과는 이 브라우저에서 다시 열 때 저장합니다. 6시간 안에 열지 않거나 서버를 끄면 사라집니다.'}
        </p>
      )}
    </div>
  );
}
