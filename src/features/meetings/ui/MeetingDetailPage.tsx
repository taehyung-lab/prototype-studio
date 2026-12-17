import { ArrowLeft } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Detail, RecordView } from '@/shared/ui/web-kit/detail';
import { useMeeting } from '../model/use-meetings';
import { MeetingStatus } from './MeetingStatus';

export function MeetingDetailPage({ id, onBack }: { id: string; onBack: () => void }) {
  const state = useMeeting(id);
  return (
    <div className="flex flex-col gap-5">
      <Button variant="ghost" className="self-start" onClick={onBack}>
        <ArrowLeft />
        회의 목록
      </Button>
      <RecordView state={state} missing={<p>회의를 찾을 수 없습니다.</p>}>
        {(m) => (
          <article className="grid min-w-0 gap-5">
            <header className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="text-xl font-semibold wrap-anywhere">{m.title}</h1>
              <MeetingStatus status={m.status} />
            </header>
            <section className="rounded-xl border bg-white p-6">
              <Detail.Fields>
                <Detail.Field label="회의일">{m.meetingDate}</Detail.Field>
                <Detail.Field label="등록자">{m.author}</Detail.Field>
              </Detail.Fields>
              <div className="mt-3 border-t pt-3">
                <Detail.Fields className="grid-cols-1">
                  <Detail.Field label="회의 내용">{m.notes}</Detail.Field>
                </Detail.Fields>
              </div>
            </section>
            <section className="rounded-xl border bg-white p-6">
              <h2 className="mb-3 font-semibold">참고 자료</h2>
              <Detail.Fields className="grid-cols-1">
                <Detail.Field label="참고 링크 · 본문 미확인">
                  {m.link && (
                    <a
                      className="underline"
                      target="_blank"
                      rel="noopener noreferrer"
                      href={m.link}
                    >
                      {m.link}
                    </a>
                  )}
                </Detail.Field>
                <Detail.Field label="참고 문서 본문">{m.reference}</Detail.Field>
                {m.fileName && <Detail.Field label={m.fileName}>{m.fileBody}</Detail.Field>}
              </Detail.Fields>
            </section>
            {m.status === 'queued' && (
              <p className="text-sm text-slate-600">
                정리 요청이 저장되었습니다. AI 실행은 아직 연결되지 않았습니다.
              </p>
            )}
          </article>
        )}
      </RecordView>
    </div>
  );
}
