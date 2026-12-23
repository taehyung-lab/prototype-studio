import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Textarea } from '@/shared/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import type { Meeting, Version } from '../../model/meeting';
import { coverageSummary, type CoverageRow } from '../../model/demo-coverage';
import {
  checkStates,
  inDemo,
  needsNote,
  type Check,
  type CheckState,
} from '../../model/requirements';

const unchecked = '확인 전';
/** 화면 위치 이름 'element-65 · 일괄 승인'에서 사람이 읽을 부분만 남긴다. */
const placeName = (area: string) => {
  const name = area.split(' · ').slice(1).join(' · ') || area;
  return name.length > 24 ? name.slice(0, 24) + '…' : name;
};
const tone: Record<string, string> = {
  반영됨: 'done',
  빠짐: 'missing',
  '다르게 됨': 'different',
  [unchecked]: 'open',
};
/**
 * 요구사항 확인표. 한 요구사항을 한 줄로 보여 주고 누른 줄만 펼쳐 연결된 화면과 메모를 보여 준다.
 * 메모는 무엇이 빠졌거나 어떻게 달라야 하는지이며 수정 요청에 그대로 들어간다.
 */
export function Checklist({
  m,
  v,
  n,
  coverage,
  viewing,
  view,
  back,
  save,
}: {
  m: Meeting;
  v: Version;
  n: number;
  /** 시연 대상마다 원문, 화면 위치, 조작을 확인한 결과. */
  coverage: CoverageRow[];
  /** 시연에서 보고 있는 요구사항과 위치 순번 */
  viewing?: { key: string; index: number };
  view: (key: string, index: number) => void;
  back: () => void;
  save: (next: Meeting) => Promise<boolean>;
}) {
  const previous = m.versions[n - 2];
  const points = v.notes.points.filter(inDemo);
  const [open, setOpen] = useState('');
  const [editing, setEditing] = useState<{ key: string; state: CheckState; note: string }>();
  const [onlyOpen, setOnlyOpen] = useState(false);
  // 저장이 끝나기 전에 다른 상태를 고르면 이전 회의 사본으로 저장해 충돌하므로 잠시 막는다.
  const [saving, setSaving] = useState(false);
  const count = (state: CheckState) =>
    points.filter((p) => v.checks?.[p.id]?.state === state).length;
  const checked = points.filter((p) => v.checks?.[p.id]).length;

  /** closeEditor: 메모를 저장했을 때만 편집 칸을 닫는다. 상태만 먼저 저장할 때는 열어 둔다. */
  async function store(key: string, check: Check | null, closeEditor = true) {
    const checks = { ...v.checks };
    if (check) checks[key] = check;
    else delete checks[key];
    setSaving(true);
    const ok = await save({
      ...m,
      versions: m.versions.map((row) => (row === v ? { ...row, checks } : row)),
    });
    setSaving(false);
    if (ok && closeEditor) setEditing(undefined);
  }
  /**
   * 상태를 바꿀 때 메모 처리. 반영됨은 메모를 지운다. 다르게 됨은 이전 메모를 채운 편집 칸을 열어
   * 무엇이 다른지 다시 적게 하고, 저장해야 상태가 바뀐다. 빠짐은 바로 저장하고 메모 칸을 열어 둔다.
   */
  function choose(key: string, value: string) {
    const current = v.checks?.[key];
    if (value === unchecked) return void store(key, null);
    const state = value as CheckState;
    if (state === current?.state) return;
    setOpen(key);
    if (state === '반영됨') {
      setEditing(undefined);
      return void store(key, { state });
    }
    const draft = { key, state, note: current?.note ?? '' };
    setEditing(draft);
    if (!needsNote(state)) void store(key, { state, note: current?.note }, false);
  }

  return (
    <section className="checklist" aria-label="요구사항 확인표">
      <p className="check-summary" role="status">
        확인 {checked}/{points.length}
        {count('빠짐') > 0 && <b className="missing"> · 빠짐 {count('빠짐')}</b>}
        {count('다르게 됨') > 0 && <b className="different"> · 다르게 됨 {count('다르게 됨')}</b>}
      </p>
      <p className="coverage">{coverageSummary(coverage)}</p>
      <label className="tools only-open">
        <Checkbox checked={onlyOpen} onCheckedChange={(on) => setOnlyOpen(on === true)} />
        확인 안 한 것만 보기
      </label>
      {points
        .filter((p) => !onlyOpen || !v.checks?.[p.id])
        .map((p) => {
          const covered = coverage.find((r) => r.id === p.id);
          const areas = covered?.areas ?? [];
          const check = v.checks?.[p.id];
          const before = previous?.checks?.[p.id];
          const expanded = open === p.id || editing?.key === p.id;
          const draft = editing?.key === p.id ? editing : undefined;
          return (
            <div
              role="group"
              aria-label={p.id + ' ' + p.text}
              className={'check-row ' + (viewing?.key === p.id ? 'viewing' : '')}
              aria-current={viewing?.key === p.id || undefined}
              key={p.id}
            >
              <div className="check-line">
                <Button
                  variant="ghost"
                  className="check-title"
                  title={p.text}
                  aria-pressed={viewing?.key === p.id}
                  onClick={() => (viewing?.key === p.id ? back() : view(p.id, 0))}
                >
                  <strong>{p.id}</strong>
                  <span>{p.text}</span>
                </Button>
              </div>
              <div className="check-foot">
                <p className="check-meta">
                  {areas.length ? '화면 ' + areas.length + '곳' : '연결된 화면 없음 · 빠짐 후보'}
                  {' · 원문 ' + (covered?.evidence.length ?? 0) + '줄'}
                  {before && ' · v' + (n - 1) + ' · ' + before.state}
                  <span className="operation" data-state={covered?.operation}>
                    {covered?.operation}
                  </span>
                </p>
                <Select
                  value={check?.state ?? unchecked}
                  disabled={saving}
                  onValueChange={(value) => value && choose(p.id, value)}
                >
                  <SelectTrigger
                    aria-label={p.id + ' 확인 상태'}
                    className={'state ' + tone[check?.state ?? unchecked]}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[unchecked, ...checkStates].map((state) => (
                      <SelectItem key={state} value={state}>
                        {state}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={p.id + ' 자세히'}
                  aria-expanded={expanded}
                  onClick={() => {
                    setOpen(expanded ? '' : p.id);
                    if (expanded) setEditing(undefined);
                  }}
                >
                  <ChevronDown className={expanded ? 'flip' : ''} />
                </Button>
              </div>
              {check?.note && !draft && <p className="check-note">{check.note}</p>}
              {expanded && (
                <div className="check-detail">
                  {covered?.unsupported && <p>시연에서 조작할 수 없음 · {covered.unsupported}</p>}
                  {covered?.operation === '조작 미확인' && (
                    <p>자동으로 확인하지 못했습니다. 직접 눌러 보고 상태를 고르세요.</p>
                  )}
                  {!!covered?.checks.length && (
                    <ul className="operations" aria-label={p.id + ' 조작 확인'}>
                      {covered.checks.map((c) => (
                        <li key={c.name}>
                          {c.ok === undefined ? '확인 전' : c.ok ? '통과' : '실패'} · {c.name}
                          {c.actual && ' → ' + c.actual}
                        </li>
                      ))}
                    </ul>
                  )}
                  {areas.length > 0 && (
                    <div className="check-places">
                      {areas.map((name, index) => (
                        <Button
                          key={name}
                          variant="outline"
                          size="sm"
                          title={name}
                          aria-pressed={viewing?.key === p.id && viewing.index === index}
                          onClick={() => view(p.id, index)}
                        >
                          {placeName(name)}
                        </Button>
                      ))}
                    </div>
                  )}
                  {before?.note && (
                    <p>
                      v{n - 1}에서 {before.state}: {before.note}
                    </p>
                  )}
                  {draft ? (
                    <form
                      className="stack"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void store(p.id, { state: draft.state, note: draft.note.trim() });
                      }}
                    >
                      <label>
                        {needsNote(draft.state)
                          ? '무엇이 다르고, 어떻게 되어야 하나요?'
                          : '빠진 내용 메모 (선택)'}
                        <Textarea
                          aria-label={p.id + ' 메모'}
                          value={draft.note}
                          placeholder="예) 합계가 승인 창에만 나옴 → 항목을 고를 때 바로 보여야 함"
                          onChange={(e) => setEditing({ ...draft, note: e.target.value })}
                        />
                      </label>
                      <div className="tools end">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setEditing(undefined)}
                        >
                          취소
                        </Button>
                        <Button
                          type="submit"
                          disabled={saving || (needsNote(draft.state) && !draft.note.trim())}
                        >
                          {draft.state} 저장
                        </Button>
                      </div>
                    </form>
                  ) : (
                    check &&
                    check.state !== '반영됨' && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setEditing({ key: p.id, state: check.state, note: check.note ?? '' })
                        }
                      >
                        메모 {check.note ? '고치기' : '쓰기'}
                      </Button>
                    )
                  )}
                </div>
              )}
            </div>
          );
        })}
    </section>
  );
}
