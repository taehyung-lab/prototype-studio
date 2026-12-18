import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/shared/ui/dialog';
import { X } from 'lucide-react';
import { SourceKindSelect } from '../SourceKindSelect';
import { useAppendSource } from '../../model/use-append-source';
import { guessKind, type Source, type SourceKind } from '../../model/meeting';
import { readDocument } from '../../model/read-document';
import type { Actions } from './MeetingPage';

/**
 * 다음 회의(예: 1차 시연 회의)의 회의록이나 바뀐 합의서를 같은 회의에 덧붙인다.
 * AI로 다시 정리하면 기존 요구사항 키를 유지한 채 정리를 갱신하고, 기존 시연은 '수정됨'이 된다.
 */
export function AppendSourceDialog({
  m,
  save,
  close,
}: Omit<Actions, 'show'> & { close: () => void }) {
  const nextRound = Math.max(1, ...m.sources.map((s) => s.round ?? 1)) + 1;
  const [kind, setKind] = useState<SourceKind>('회의록');
  const [round, setRound] = useState(nextRound);
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<Source[]>([]);
  const [ai, setAI] = useState(true);
  const { busy, failed, fail, append } = useAppendSource(m, save, close);
  async function attach(input: File[]) {
    fail('');
    for (const file of input) {
      try {
        const doc = await readDocument(file);
        setFiles((prev) => [...prev, { ...doc, kind: guessKind(file.name) }]);
      } catch (e) {
        fail(e instanceof Error ? e.message : file.name + ' 읽기 실패');
      }
    }
  }
  async function submit() {
    const added: Source[] = [
      ...(body.trim() ? [{ name: round + '차 ' + kind, body, kind }] : []),
      ...files,
    ].map((s) => ({ ...s, round }));
    await append(added, ai);
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && close()}>
      <DialogContent className="ws dialog">
        <DialogTitle>자료 덧붙이기</DialogTitle>
        <DialogDescription>
          다음 회의의 회의록, 바뀐 합의서나 Q&A를 이 회의에 더합니다. 기존 자료와 시연 버전은 그대로
          남습니다.
        </DialogDescription>
        <fieldset className="stack" disabled={busy}>
          <div className="pair">
            <label>
              붙여 넣은 내용의 자료 종류
              <SourceKindSelect
                label="붙여 넣은 내용의 자료 종류"
                value={kind}
                onChange={setKind}
              />
            </label>
            <label>
              회의 차수
              <Input
                type="number"
                min={1}
                value={round}
                onChange={(e) => setRound(Math.max(1, Number(e.target.value) || 1))}
              />
            </label>
          </div>
          <label>
            내용
            <Textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="회의록이나 문서 본문을 붙여 넣으세요."
            />
          </label>
          <label className="upload">
            파일 추가
            <Input
              type="file"
              accept=".txt,.md,.pdf,.docx,.html,.htm"
              multiple
              onChange={(e) => {
                void attach(Array.from(e.target.files ?? []));
                e.target.value = '';
              }}
            />
          </label>
          {files.map((f, i) => (
            <div className="line" key={i}>
              <span className="grow">{f.name}</span>
              <SourceKindSelect
                label={f.name + ' 자료 종류'}
                value={f.kind ?? '기타'}
                onChange={(next) =>
                  setFiles(files.map((x, j) => (j === i ? { ...x, kind: next } : x)))
                }
              />
              <Button
                type="button"
                variant="ghost"
                aria-label={f.name + ' 삭제'}
                onClick={() => setFiles(files.filter((_, j) => j !== i))}
              >
                <X />
              </Button>
            </div>
          ))}
          <label className="tools">
            <Checkbox checked={ai} onCheckedChange={(on) => setAI(on === true)} />
            AI로 다시 정리
          </label>
          <p>
            {ai
              ? '전체 자료와 기존 요구사항을 Codex에 보내 정리를 갱신합니다. 같은 요구사항은 같은 번호를 유지합니다.'
              : '자료만 덧붙이고 정리는 그대로 둡니다.'}
          </p>
          {busy && <p role="status">Codex가 자료를 다시 정리하고 있습니다.</p>}
          {failed && <p role="alert">{failed}</p>}
          <div className="tools end">
            <Button type="button" variant="outline" onClick={close}>
              취소
            </Button>
            <Button type="button" onClick={() => void submit()}>
              덧붙이기
            </Button>
          </div>
        </fieldset>
      </DialogContent>
    </Dialog>
  );
}
