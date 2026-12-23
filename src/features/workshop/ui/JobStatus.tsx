import { Button } from '@/shared/ui/button';
import type { Meeting } from '../model/meeting';
import type { MeetingJob } from '../model/use-meeting-analysis';
import { WorkProgress } from './WorkProgress';

/** 이 회의에서 진행 중이거나 멈춘 AI 작업. 창을 닫거나 새로고침한 뒤 다시 열어도 여기서 이어 간다. */
export function JobStatus({
  m,
  work,
  blocked = false,
}: {
  m: Meeting;
  work: MeetingJob;
  blocked?: boolean;
}) {
  const { active, stuck, failed, resume, cancel, discard } = work;
  if (active) return <WorkProgress job={active} cancel={cancel} />;
  if (!stuck) return failed ? <p role="alert">{failed}</p> : null;
  const name =
    stuck.problem?.step === 'demo' ? '시연 만들기' : stuck.adding ? '자료 덧붙이기' : '상세 분석';
  return (
    <>
      <p role="alert">
        {name} 작업이 멈췄습니다{stuck.stopped ? ' · ' + stuck.stopped : ''}. {failed}
      </p>
      {stuck.adding > 0 && <p>덧붙이던 자료 {stuck.adding}개는 아직 회의에 없습니다.</p>}
      <p>
        {stuck.state === 'conflict'
          ? '바뀐 내용을 확인한 뒤 이어서 하세요.'
          : '끝난 묶음과 단계는 다시 하지 않고 멈춘 곳부터 이어서 합니다.'}
      </p>
      <div className="tools wrap">
        <Button disabled={blocked} onClick={() => void resume(m)}>
          {name} 이어서 하기
        </Button>
        <Button variant="outline" onClick={discard}>
          이 작업 버리기
        </Button>
      </div>
    </>
  );
}
