import { Checkbox } from '@/shared/ui/checkbox';
import { Input } from '@/shared/ui/input';
import { Paperclip, X, NotebookPen } from 'lucide-react';
import { Form } from '@/shared/ui/web-kit/form/form';
import { Button } from '@/shared/ui/button';
import { WorkshopLayout } from '../WorkshopLayout';
import { useRegistration, type Fields } from '../../model/use-registration';
import { sourceKinds } from '../../model/meeting';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
const kindOptions = sourceKinds.map((value) => ({ value, label: value }));
const F = Form.of<Fields>();
export function MeetingCreatePage({
  back,
  created,
}: {
  back: () => void;
  created: (id: string) => Promise<void>;
}) {
  const {
    readLink,
    importing,
    imported,
    ai,
    setAI,
    summarizing,
    editor,
    files,
    changeFiles,
    warning,
    reading,
    attach,
  } = useRegistration(created);
  return (
    <WorkshopLayout back={back}>
      <div className="narrow">
        <header>
          <div>
            <div className="eyebrow">
              <NotebookPen size={16} />새 회의 노트
            </div>
            <h1>회의 등록</h1>
          </div>
          <p>입력 중 자동 임시 저장</p>
        </header>
        <Form editor={editor} protect={false}>
          <fieldset className="stack" disabled={summarizing || importing}>
            <F.TextArea
              name="notes"
              label="회의 내용"
              description="글을 입력하거나 회의록을 붙여 넣으세요. 문서 또는 링크 하나만으로도 등록할 수 있습니다."
            />
            <F.Select
              name="notesKind"
              label="입력한 글의 자료 종류"
              description="합의서로 표시한 자료에 근거한 요구사항만 합의로 봅니다."
              options={kindOptions}
            />
            <div
              className="tools drop"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (!reading && !summarizing) void attach(Array.from(e.dataTransfer.files));
              }}
            >
              <label className="upload">
                <Paperclip size={16} />
                파일 추가
                <Input
                  className="sr-only"
                  type="file"
                  accept=".txt,.md,.pdf,.docx,.html,.htm"
                  multiple
                  disabled={reading}
                  onChange={(e) => {
                    void attach(Array.from(e.target.files ?? []));
                    e.target.value = '';
                  }}
                />
              </label>
              <p>TXT · MD · PDF · DOCX · HTML / 파일당 10MB 이내 · 여기에 끌어 놓기</p>
            </div>
            {reading && <p role="status">문서에서 본문을 읽고 있습니다.</p>}
            {files.map((file, i) => (
              <div className="line" key={i}>
                <span className="grow">{file.name}</span>
                <Select
                  value={file.kind ?? '기타'}
                  onValueChange={(kind) => {
                    if (kind) changeFiles(files.map((f, j) => (j === i ? { ...f, kind } : f)));
                  }}
                >
                  <SelectTrigger aria-label={file.name + ' 자료 종류'}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {sourceKinds.map((kind) => (
                      <SelectItem key={kind} value={kind}>
                        {kind}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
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
                description="한 줄에 한 주소를 입력하세요. 기본은 주소만 저장합니다."
              />
              <Button
                variant="outline"
                type="button"
                onClick={() => void readLink()}
                disabled={importing || reading}
              >
                노션 본문 가져오기
              </Button>
              <p role="status">
                {importing
                  ? 'Ego에서 페이지를 읽고 있습니다.'
                  : imported ||
                    'Ego에서 현재 페이지 본문만 읽습니다. 첨부 파일과 하위 페이지는 별도로 추가하세요.'}
              </p>
              <details open={!!imported}>
                <summary>참고 문서 본문 붙여넣기</summary>
                <F.TextArea name="reference" label="참고 문서 본문" />
                <F.Select
                  name="referenceKind"
                  label="참고 문서의 자료 종류"
                  options={kindOptions}
                />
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
            <F.TextArea
              name="teams"
              label="참석 팀 (선택)"
              description="한 줄에 한 팀을 적고, 아는 경우 콜론 뒤에 참석자를 적으세요. 예) 운영팀: 김가상, 박가상"
            />
            <F.Failure />
            <label className="tools">
              <Checkbox
                checked={ai}
                onCheckedChange={(v) => setAI(v === true)}
                disabled={summarizing}
              />
              AI로 회의 정리
            </label>
            <p>
              {ai
                ? '제목·회의일·회의 내용과 문서 본문을 Codex에 전송합니다. 참고 링크는 제외합니다. 가상 자료를 사용하세요.'
                : '선택하지 않으면 원문을 줄 단위로 정리합니다.'}
            </p>
            {summarizing && (
              <p role="status">Codex가 발언과 팀별 업무, 요구사항을 정리하고 있습니다.</p>
            )}
            <div className="tools end">
              <Button type="button" variant="outline" onClick={back}>
                나중에 계속
              </Button>
              <F.Submit>회의 등록하기</F.Submit>
            </div>
          </fieldset>
        </Form>
      </div>
    </WorkshopLayout>
  );
}
