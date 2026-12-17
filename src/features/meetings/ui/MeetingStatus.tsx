import type { MeetingRow } from '../model/meeting';
const labels = { queued: '정리 대기', running: '정리 중', failed: '정리 실패', done: '정리 완료' };
export function MeetingStatus({ status }: { status: MeetingRow['status'] }) {
  return (
    <span className="rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-700">
      {labels[status]}
    </span>
  );
}
