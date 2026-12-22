import { useRef, useState } from 'react';
import { NotebookPen } from 'lucide-react';
import { Form } from '@/shared/ui/web-kit/form/form';
import { Button } from '@/shared/ui/button';
import { WorkshopLayout } from '../WorkshopLayout';
import { useRegistration, type Fields } from '../../model/use-registration';
import { sourceKinds } from '../../model/meeting';
import { RequestMaterials, type MaterialsHandle } from '../RequestMaterials';
import { SendScope } from '../SendScope';
import { WorkProgress } from '../WorkProgress';
import { AgendaReviewDialog } from './AgendaReviewDialog';
const kindOptions = sourceKinds.map((value) => ({ value, label: value }));
const F = Form.of<Fields>();
/** 회의 등록: 글·파일·링크 중 무엇이든 넣고 AI 초안을 확인하면 시연까지 만든다. */
export function MeetingCreatePage({
  back,
  created,
  demo,
}: {
  back: () => void;
  created: (id: string) => Promise<void>;
  demo: (id: string) => Promise<void>;
}) {
  const [reading, setReading] = useState(false);
  const attached = useRef<MaterialsHandle>(null);
  const {
    editor,
    materials,
    setMaterials,
    readTime,
    warning,
    sources,
    review,
    sketching,
    cancelSketch,
    busy,
    job,
    cancel,
    keepEdits,
    stopped,
    confirm,
    resume,
    closeReview,
    openMeeting,
  } = useRegistration({
    created,
    demo,
    readPendingLink: async () => (await attached.current?.readPendingLink()) ?? '',
  });
  return (
    <WorkshopLayout back={back}>
      <div className="narrow">
        <header>
          <div>
            <div className="eyebrow">
              <NotebookPen size={16} />새 프로젝트 · 자료 분석
            </div>
            <h1>회의 등록</h1>
          </div>
          <p>입력 중 자동 임시 저장</p>
        </header>
        <Form editor={editor} protect={false}>
          <div className="stack">
            <F.TextArea
              name="notes"
              label="회의 내용"
              description="회의록을 붙여 넣거나 짧게 적으세요. 파일이나 노션·피그마 링크만 넣어도 됩니다."
            />
            <RequestMaterials
              onReading={setReading}
              readTime={readTime}
              materials={materials}
              change={setMaterials}
              withKind
              ref={attached}
            />
            {materials.length > 0 && <SendScope sources={sources} />}
            {warning && <p role="alert">{warning}</p>}
            <details className="more">
              <summary>더 알려 주기 (선택)</summary>
              <div className="stack">
                <div className="pair">
                  <F.Text
                    name="title"
                    label="회의 제목"
                    description="비워 두면 AI가 정하거나 첫 문장을 사용합니다."
                  />
                  <F.Text name="date" label="회의일" />
                </div>
                <F.Select
                  name="notesKind"
                  label="입력한 글의 자료 종류"
                  description="개발 기획은 회의 결과와 비교하고 합의서는 결정의 근거로 표시합니다."
                  options={kindOptions}
                />
                <F.TextArea
                  name="teams"
                  label="참석 팀 (선택)"
                  description="한 줄에 한 팀을 적고, 아는 경우 콜론 뒤에 참석자를 적으세요. 예) 운영팀: 김가상, 박가상"
                />
              </div>
            </details>
            <F.Failure />
            <p>
              AI로 정리하기는 회의 내용, 문서 본문, 시안 이미지를 Codex에 보냅니다. 링크 주소는
              보내지 않습니다. 가상 자료를 사용하세요.
            </p>
            {sketching && <WorkProgress job={sketching} cancel={cancelSketch} />}
            <fieldset disabled={reading || !!sketching} className="tools end">
              <Button type="button" variant="outline" onClick={back}>
                나중에 계속
              </Button>
              <F.Submit mode="secondary">AI 없이 등록</F.Submit>
              <F.Submit>AI로 정리하기</F.Submit>
            </fieldset>
          </div>
        </Form>
      </div>
      {review && (
        <AgendaReviewDialog
          initial={review.draft}
          edited={keepEdits}
          busy={busy}
          job={job}
          stopped={stopped}
          confirm={(draft, reviewMs) => void confirm(draft, reviewMs)}
          resume={() => void resume()}
          cancel={cancel}
          close={closeReview}
          openMeeting={(id) => void openMeeting(id)}
          openList={back}
        />
      )}
    </WorkshopLayout>
  );
}
