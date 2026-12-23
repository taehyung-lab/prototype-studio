import { Button } from '@/shared/ui/button';
import { analysisSummary } from '../../model/generation-input';
import type { Meeting } from '../../model/meeting';
import { useMeetingJob } from '../../model/use-meeting-analysis';
import { JobStatus } from '../JobStatus';
import { WorkTimes } from '../WorkTimes';

/**
 * 상세 분석을 마쳤는지와 원문이 연결된 범위, 진행 중이거나 멈춘 AI 작업.
 * 마쳤고 모두 연결됐고 남은 작업이 없으면 마지막 작업에 걸린 시간만 남는다.
 */
export function AnalysisPanel({
  m,
  preview,
  blocked,
}: {
  m: Meeting;
  /** 초안으로 시연을 만드는 창을 연다. 첫 시연이 있거나 요구사항이 없으면 주지 않는다. */
  preview?: () => void;
  /** 저장하지 않은 내용 수정이 있으면 분석 결과가 그 수정과 어긋나므로 먼저 저장하게 한다. */
  blocked: boolean;
}) {
  const work = useMeetingJob(m.id);
  const { active, stuck, ended, failed, analyze, analyzeAll } = work;
  const { complete, text, reason, action, unread } = analysisSummary(m);
  // 끝난 작업의 시간은 확인할 일이 아니므로 상태 영역 밖에 한 줄로 둔다.
  const times = ended && (
    <div className="noprint">
      <WorkTimes job={ended} />
    </div>
  );
  if (complete && !active && !failed) return times;
  return (
    <section className="stack analysis-panel noprint" aria-label="상세 분석 상태">
      <b>{text}</b>
      {!active && !failed && reason && <p>{reason}</p>}
      {!active && unread.length > 0 && (
        <details>
          <summary>이번 분석이 확인하지 않은 범위 {unread.length}건</summary>
          <ul>
            {unread.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </details>
      )}
      <JobStatus m={m} work={work} blocked={blocked} />
      {times}
      {!active && (
        <>
          {!stuck && action === '상세 분석 이어서 하기' && (
            <p>저장된 자료를 그대로 씁니다. 남아 있는 중간 결과가 없으면 첫 묶음부터 분석합니다.</p>
          )}
          {blocked && <p>작성 중인 수정 내용을 먼저 저장하거나 초안을 삭제하세요.</p>}
          <div className="tools wrap">
            {!stuck && !complete && (
              <Button
                disabled={blocked}
                onClick={() => void (unread.length ? analyzeAll(m) : analyze(m))}
              >
                {unread.length ? '전체 자료 다시 분석' : action}
              </Button>
            )}
            {preview && (
              <Button variant="outline" onClick={preview}>
                초안으로 미리보기
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
