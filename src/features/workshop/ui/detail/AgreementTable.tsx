import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import type { AgreementState } from '../../model/agreement';
import { decisionGroups, proposalText, statusCounts, type TrackingRow } from '../../model/tracking';

/**
 * 합의 추적표. 회의에서 나온 항목마다 어디까지 정해졌는지(상태), 몇 회차에서 나왔는지, 다음에 누가 정할지,
 * 개발 기획에 들어갔는지와 원문 근거 줄을 보여 준다. 위의 칸을 눌러 상태별로 거르고 '결정 필요'로 담당별 목록을 본다.
 */
export function AgreementTable({ rows }: { rows: TrackingRow[] }) {
  const [filter, setFilter] = useState<AgreementState | '' | '결정 필요'>('');
  const hasPlan = rows.some((r) => r.plan);
  const linked = rows.some((r) => r.areas.length);
  const groups = decisionGroups(rows);
  const visible = filter && filter !== '결정 필요' ? rows.filter((r) => r.status === filter) : rows;
  const chip = (value: typeof filter, label: string) => (
    <Button
      key={label}
      size="sm"
      variant={filter === value ? 'default' : 'outline'}
      aria-pressed={filter === value}
      onClick={() => setFilter(value)}
    >
      {label}
    </Button>
  );
  return (
    <div className="agreement-table">
      <div className="tools wrap" role="group" aria-label="상태별 보기">
        {chip('', '전체 ' + rows.length)}
        {statusCounts(rows).map((c) => chip(c.state, c.state + ' ' + c.count))}
        {chip('결정 필요', '결정 필요 ' + groups.reduce((n, g) => n + g.items.length, 0))}
      </div>
      {filter === '결정 필요' ? (
        groups.map((g) => (
          <section key={g.owner} className="decision-group" aria-label={g.owner + ' 결정 필요'}>
            <h3>
              {g.owner} · {g.items.length}건
            </h3>
            <ul>
              {g.items.map((r) => (
                <li key={r.id}>
                  <b>{r.id}</b> [{r.status}
                  {r.session && ' · ' + r.session}] {r.text} <Reasons row={r} />
                </li>
              ))}
            </ul>
          </section>
        ))
      ) : (
        <table>
          <thead>
            <tr>
              <th>키</th>
              <th>회차</th>
              <th>항목</th>
              <th>상태</th>
              <th>다음 담당</th>
              {hasPlan && <th>개발 기획</th>}
              {linked && <th>시연 위치</th>}
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.id} id={'point-' + r.id} className={r.shown ? '' : 'candidate'}>
                <th scope="row">{r.id}</th>
                <td>{r.session || '-'}</td>
                <td>
                  {r.text} <Reasons row={r} />
                  {r.inAgreementDoc && <span className="badge">합의서 확인</span>}
                  {!r.shown && <span className="badge">시연 제외</span>}
                  {r.hasRefs && (
                    <details>
                      <summary>
                        {r.evidence.length ? '근거 ' + r.evidence.length + '줄' : '근거 확인 안 됨'}
                      </summary>
                      {r.evidence.map((e) => (
                        <small className="evidence" key={e.ref}>
                          <b>{e.ref}</b> {e.line}
                        </small>
                      ))}
                    </details>
                  )}
                </td>
                <td className="status" data-status={r.status}>
                  {r.status}
                </td>
                <td>{r.owner || '-'}</td>
                {hasPlan && (
                  <td>
                    {r.plan?.state ?? '-'}
                    {r.plan?.note && <small className="evidence">{r.plan.note}</small>}
                  </td>
                )}
                {linked && <td>{r.areas.length ? '화면 ' + r.areas.length + '곳' : '-'}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** 개발 처리와 확인할 이유, 고르기 전의 제안, 남은 질문. */
function Reasons({ row }: { row: TrackingRow }) {
  return (
    <>
      {row.scope && <span className="badge">{row.scope}</span>}{' '}
      {row.review && <strong>{row.review}</strong>}
      {row.proposal && <small className="evidence">{proposalText(row)}</small>}
      {row.question && <small className="evidence">질문 · {row.question}</small>}
    </>
  );
}
