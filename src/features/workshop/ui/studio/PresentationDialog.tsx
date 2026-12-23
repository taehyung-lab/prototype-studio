import { useState } from 'react';
import { strToU8, zipSync } from 'fflate';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import type { Actions } from '../detail/MeetingPage';
import { download } from '../download';
import { preparePresentation, editLabels } from '../../model/presentation';
import { evidenceWarning } from '../../model/generation-input';
import { trackingRows } from '../../model/tracking';
import type { Presentation } from '../../model/meeting';

export function PresentationDialog({
  m,
  save,
  n,
  close,
}: Pick<Actions, 'm' | 'save'> & { n: number; close: (updated: boolean) => void }) {
  const [find, setFind] = useState(''),
    [replacement, setReplacement] = useState('');
  const [error, fail] = useState(''),
    [busy, setBusy] = useState(false);
  const v = m.versions[n - 1]!;
  const previous = m.presentations ?? [];
  const rows = trackingRows(v.notes.points, m.sources, v);
  const warning = evidenceWarning(m, v);
  const missing = rows.filter((r) => r.shown && !r.areas.length);
  function bundle(item: Presentation, round: number) {
    const data = Object.fromEntries(
      Object.entries(item.files).map(([k, val]) => [k, strToU8(val)])
    );
    download(
      m.versions[item.version - 1]!.notes.title + '_' + round + '차시연.zip',
      zipSync(data),
      'application/zip'
    );
  }
  async function submit(edit: boolean) {
    setBusy(true);
    fail('');
    try {
      if (edit) {
        const next = { ...editLabels(v, find.trim(), replacement.trim()), base: n };
        if (await save({ ...m, versions: [...m.versions, next] })) close(true);
        else fail('문구를 저장하지 못했습니다.');
      } else {
        const item = preparePresentation(m, n);
        if (!(await save({ ...m, presentations: [...previous, item] })))
          return fail('저장하지 못해 새 차수를 만들지 않았습니다.');
        bundle(item, previous.length + 1);
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : '파일을 만들지 못했습니다.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && close(false)}>
      <DialogContent className="ws dialog">
        <DialogTitle>시연본 관리 · v{n}</DialogTitle>
        <DialogDescription>
          선택한 버전을 회차별로 보관합니다. ZIP에 합의 시연 HTML과 진행 자료, 결정 목록, 회의
          근거가 포함됩니다. 외부로 전송하지 않습니다.
        </DialogDescription>
        <fieldset disabled={busy} className="stack">
          {(v.layout || v.design) && (
            <details>
              <summary>문구 직접 수정</summary>
              <div className="stack">
                <p>일치하는 모든 문구를 바꿔 새 버전으로 저장합니다.</p>
                <Input
                  aria-label="기존 문구"
                  value={find}
                  onChange={(e) => setFind(e.target.value)}
                />
                <Input
                  aria-label="새 문구"
                  value={replacement}
                  onChange={(e) => setReplacement(e.target.value)}
                />
                <Button onClick={() => void submit(true)}>새 버전으로 저장</Button>
              </div>
            </details>
          )}
          {warning && <p className="notice">{warning}. 전달 파일에도 표시합니다.</p>}
          {missing.length > 0 && <p>화면 연결 확인 필요 · {missing.map((r) => r.id).join(', ')}</p>}
          {v.revision !== m.revision && (
            <p>이 버전 이후 회의 내용이 변경되었습니다. 선택한 버전의 내용을 내보냅니다.</p>
          )}
          {previous.map((item, i) => (
            <div className="tools" key={i}>
              <b>
                {i + 1}차 · v{item.version}
              </b>
              <small>{new Date(item.createdAt).toLocaleDateString('ko-KR')}</small>
              <Button variant="outline" onClick={() => bundle(item, i + 1)}>
                다시 다운로드
              </Button>
            </div>
          ))}
          {error && <p role="alert">{error}</p>}
          <Button onClick={() => void submit(false)}>
            {previous.length + 1}차 시연본 저장 및 다운로드
          </Button>
        </fieldset>
      </DialogContent>
    </Dialog>
  );
}
