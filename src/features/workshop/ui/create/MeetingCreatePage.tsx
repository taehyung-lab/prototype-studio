import { Input } from '@/shared/ui/input';
import { Paperclip, X } from 'lucide-react';
import { Form } from '@/shared/ui/web-kit/form/form';
import { Button } from '@/shared/ui/button';
import { WorkshopLayout } from '../WorkshopLayout';
import { useRegistration, type Fields } from '../../model/use-registration';
const F = Form.of<Fields>();
export function MeetingCreatePage({
  back,
  created,
}: {
  back: () => void;
  created: (id: string) => Promise<void>;
}) {
  const { editor, files, changeFiles, warning, reading, attach } = useRegistration(created);
  return (
    <WorkshopLayout back={back}>
      <div className="narrow">
        <header>
          <h1>회의 등록</h1>
          <p>입력 중 자동 임시 저장</p>
        </header>
        <Form editor={editor} protect={false}>
          <div className="stack">
            <F.TextArea
              name="notes"
              label="회의 내용"
              description="글을 입력하거나 회의록을 붙여 넣으세요. 문서 또는 링크 하나만으로도 등록할 수 있습니다."
            />
            <div
              className="tools drop"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (!reading) void attach(Array.from(e.dataTransfer.files));
              }}
            >
              <label className="upload">
                <Paperclip size={16} />
                파일 추가
                <Input
                  className="sr-only"
                  type="file"
                  accept=".txt,.md,.pdf,.docx"
                  multiple
                  disabled={reading}
                  onChange={(e) => {
                    void attach(Array.from(e.target.files ?? []));
                    e.target.value = '';
                  }}
                />
              </label>
              <p>TXT · MD · PDF · DOCX / 파일당 10MB 이내 · 여기에 끌어 놓기</p>
            </div>
            {reading && <p role="status">문서에서 본문을 읽고 있습니다.</p>}
            {files.map((file, i) => (
              <div className="line" key={i}>
                {file.name}
                <Button
                  type="button"
                  variant="ghost"
                  disabled={reading}
                  aria-label={file.name + ' 삭제'}
                  onClick={() => changeFiles(files.filter((_, j) => i !== j))}
                >
                  <X />
                </Button>
              </div>
            ))}
            {warning && <p role="alert">{warning}</p>}
            <div className="stack">
              <F.TextArea
                name="links"
                label="Notion · Figma 등 참고 링크"
                description="한 줄에 한 주소를 입력하세요. 링크는 주소만 저장합니다."
              />
              <details>
                <summary>참고 문서 본문 붙여넣기</summary>
                <F.TextArea name="reference" label="참고 문서 본문" />
              </details>
            </div>
            <div className="pair">
              <F.Text
                name="title"
                label="회의 제목"
                description="비워 두면 첫 문장을 사용합니다."
              />
              <F.Text name="date" label="회의일" />
            </div>
            <F.Failure />
            <p>AI 연결 전입니다. 입력한 원문을 줄 단위로 정리합니다. 가상 자료를 사용하세요.</p>
            <div className="tools end">
              <Button type="button" variant="outline" onClick={back}>
                나중에 계속
              </Button>
              <F.Submit>회의 등록하기</F.Submit>
            </div>
          </div>
        </Form>
      </div>
    </WorkshopLayout>
  );
}
