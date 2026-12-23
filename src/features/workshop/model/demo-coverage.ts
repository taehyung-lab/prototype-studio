import type { Source, Version } from './meeting';
import { trackingRows, type TrackingRow } from './tracking';
import { operationCases, type OperationResult } from './work-rules';

/**
 * 시연 대상마다 원문 연결, 화면 위치, 실제 조작 확인을 따로 센다. 셋은 서로를 대신하지 못한다.
 * 조작 확인은 규칙대로 동작했다는 뜻이고, 그 규칙이 합의와 같은지는 개발자가 확인표에서 판단한다.
 */
export type OperationState = '조작 확인' | '조작 실패' | '조작 미확인' | '미지원' | '확인 중';
export type CoverageRow = TrackingRow & {
  operation: OperationState;
  /** 확인한 조작과 결과. */
  checks: { name: string; ok?: boolean; actual?: string }[];
  /** 지원하지 않는 동작. */
  unsupported?: string;
};

export const casesOf = (v: Version) => (v.layout?.work ? operationCases(v.layout.work) : []);

/** results가 없으면 아직 확인하는 중이다. */
export function coverageRows(
  v: Version,
  sources: Source[],
  results: OperationResult[] | undefined
): CoverageRow[] {
  const cases = casesOf(v);
  return trackingRows(v.notes.points, sources, v)
    .filter((r) => r.shown)
    .map((r) => {
      const checks = cases
        .filter((c) => c.points.includes(r.id))
        .map(({ id, name }) => {
          const { ok, actual } = results?.find((x) => x.id === id) ?? {};
          return { name, ok, actual };
        });
      const unsupported = v.layout?.unsupported?.find((u) => u.point === r.id)?.note;
      const operation: OperationState = unsupported
        ? '미지원'
        : !checks.length
          ? '조작 미확인'
          : !results
            ? '확인 중'
            : checks.some((c) => c.ok === false)
              ? '조작 실패'
              : checks.every((c) => c.ok)
                ? '조작 확인'
                : '조작 미확인';
      return { ...r, operation, checks, unsupported };
    });
}

export function coverageSummary(rows: CoverageRow[]) {
  const count = (state: OperationState) => rows.filter((r) => r.operation === state).length;
  const of = (n: number) => n + '/' + rows.length;
  return [
    '시연 대상 ' + rows.length + '개',
    '원문 연결 ' + of(rows.filter((r) => r.evidence.length).length),
    '화면 위치 ' + of(rows.filter((r) => r.areas.length).length),
    '조작 확인 ' + of(count('조작 확인')),
    ...(['조작 실패', '미지원', '조작 미확인', '확인 중'] as const)
      .filter(count)
      .map((state) => state + ' ' + count(state)),
  ].join(' · ');
}
