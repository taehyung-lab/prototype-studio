import { useMemo, useRef, useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/shared/ui/dialog';
import { RequestMaterials, type MaterialsHandle } from '../RequestMaterials';
import { SendScope } from '../SendScope';
import { WorkProgress } from '../WorkProgress';
import { pendingLinkMessages } from '../../model/use-request-materials';
import { materialSources } from '../../model/use-registration';
import { SourceKindSelect } from '../SourceKindSelect';
import { sendScope } from '../../model/analysis-parts';
import { reuseProblem } from '../../model/changed-sources';
import { useAppendSource } from '../../model/use-append-source';
import { isActive } from '../../model/ai-job';
import { type Material, type Source, type SourceKind } from '../../model/meeting';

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
  const [reading, setReading] = useState(false);
  const nextRound = Math.max(1, ...m.sources.map((s) => s.round ?? 1)) + 1;
  const [kind, setKind] = useState<SourceKind>('회의록');
  const [round, setRound] = useState(nextRound);
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<Material[]>([]);
  const [ai, setAI] = useState(true);
  const [onlyChanged, setOnlyChanged] = useState(false);
  const attached = useRef<MaterialsHandle>(null);
  const { busy, failed, fail, append, job, cancel, readTime } = useAppendSource(m, save, close);
  const added = useMemo(
    () =>
      [
        ...(body.trim() ? [{ name: round + '차 ' + kind, body, kind }] : []),
        ...materialSources(files),
      ].map((s): Source => ({ ...s, round })),
    [body, round, kind, files]
  );
  const sent = useMemo(() => [...m.sources, ...added], [m.sources, added]);
  /** 이전 자료가 한 묶음이면 바뀐 자료만 읽어도 줄어드는 호출이 없어 고르게 하지 않는다. */
  const large = useMemo(() => sendScope(m.sources).parts > 1, [m.sources]);
  const problem = useMemo(() => reuseProblem(m, added), [m, added]);
  const reuses = onlyChanged && large && !problem;
  async function submit() {
    // 추가하지 않은 주소가 남아 있으면 읽기만 하고, 무엇이 들어왔는지 본 뒤 다시 누르게 한다.
    const pending = await attached.current?.readPendingLink();
    if (pending) return fail(pendingLinkMessages[pending]);
    await append(added, ai, reuses);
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
          <RequestMaterials
            onReading={setReading}
            readTime={readTime}
            materials={files}
            change={setFiles}
            withKind
            round={round}
            known={m.sources}
            ref={attached}
          />
          {ai && files.length > 0 && (
            <SendScope sources={sent} from={reuses ? m.sources.length : 0} />
          )}
          <label className="tools">
            <Checkbox checked={ai} onCheckedChange={(on) => setAI(on === true)} />
            AI로 다시 정리
          </label>
          {ai && large && (
            <>
              <label className="tools">
                <Checkbox
                  checked={reuses}
                  disabled={!!problem}
                  onCheckedChange={(on) => setOnlyChanged(on === true)}
                />
                바뀐 자료만 새로 읽기
              </label>
              <p>
                {problem
                  ? '전체 자료를 다시 읽습니다. ' + problem
                  : '이전 자료는 결정의 근거 줄과 새 자료와 낱말이 겹치는 줄만 다시 보냅니다. 다른 말로 적힌 이전 내용과의 충돌은 놓칠 수 있습니다.'}
              </p>
            </>
          )}
          <p>
            {ai
              ? reuses
                ? '덧붙인 자료와 기존 요구사항, 그 근거를 Codex에 보냅니다. 바뀌지 않은 요구사항은 그대로 둡니다.'
                : '전체 자료와 기존 요구사항을 Codex에 보내 정리를 갱신합니다. 같은 요구사항은 같은 번호를 유지합니다.'
              : '자료만 덧붙이고 정리는 그대로 둡니다.'}
          </p>
          {failed && <p role="alert">{failed}</p>}
          <div className="tools end">
            <Button type="button" variant="outline" onClick={close}>
              취소
            </Button>
            <Button type="button" disabled={reading} onClick={() => void submit()}>
              덧붙이기
            </Button>
          </div>
        </fieldset>
        {busy && isActive(job) && <WorkProgress job={job} cancel={() => void cancel()} />}
      </DialogContent>
    </Dialog>
  );
}
