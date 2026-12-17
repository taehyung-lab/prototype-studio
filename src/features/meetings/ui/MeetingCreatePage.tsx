import { Form } from '@/shared/ui/web-kit/form/form';
import type { MeetingInput } from '../model/meeting';
import { useNewMeeting } from '../model/use-meetings';

const F = Form.of<MeetingInput>();
export function MeetingCreatePage() {
  const editor = useNewMeeting();
  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-xl font-semibold">회의 등록</h1>
      <Form editor={editor}>
        <div className="flex flex-col gap-5">
          <section className="grid gap-5 rounded-xl border bg-white p-6">
            <div className="grid gap-5 md:grid-cols-[2fr_1fr]">
              <F.Text name="title" label="회의 제목" maxLength={160} />
              <F.Text name="meetingDate" label="회의일" description="YYYY-MM-DD" />
            </div>
            <F.TextArea
              name="notes"
              label="회의 내용"
              maxLength={100000}
              description="직접 입력하거나 회의록을 붙여 넣으세요. 참고 문서 본문 또는 파일만으로도 등록할 수 있습니다."
            />
          </section>
          <section className="grid gap-5 rounded-xl border bg-white p-6">
            <h2 className="font-semibold">참고 자료</h2>
            <F.Text
              name="link"
              label="Notion 또는 Figma 주소"
              description="주소만 저장합니다. 정리할 본문은 아래에 추가하세요."
              maxLength={2048}
            />
            <F.TextArea name="reference" label="참고 문서 본문" maxLength={100000} />
            <F.File
              name="file"
              label="텍스트 파일"
              accept=".txt,.md"
              description="UTF-8 TXT 또는 MD 파일 1개, 최대 100KB"
            />
          </section>
          <p className="text-sm text-slate-600">
            회의와 정리 요청이 함께 저장됩니다. AI 실행은 아직 연결되지 않았습니다.
          </p>
          <F.Failure />
          <div className="flex justify-end gap-2">
            <F.Cancel to={{ to: '/meetings' }} />
            <F.Submit>등록하고 정리 요청</F.Submit>
          </div>
        </div>
      </Form>
    </div>
  );
}
