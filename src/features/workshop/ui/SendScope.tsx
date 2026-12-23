import { useDeferredValue, useMemo } from 'react';
import { lookupSaving, sendScope } from '../model/analysis-parts';
import type { Source } from '../model/meeting';

/** from은 바뀐 자료만 읽을 때 새로 읽을 첫 자료다. 분석을 누르기 전에 AI로 가는 양과, 이름을 넣었지만 AI가 읽지 못하는 것을 보여 준다. */
export function SendScope({ sources, from = 0 }: { sources: Source[]; from?: number }) {
  const shown = useDeferredValue(sources);
  const scope = useMemo(() => sendScope(shown, { from }), [shown, from]);
  const saving = useMemo(
    () => lookupSaving(shown, { from }, scope.parts),
    [shown, from, scope.parts]
  );
  const missing = [
    { title: '본문이 없어 보내지 않는 링크', items: scope.links },
    { title: '읽지 않은 부분', items: scope.gaps },
    { title: '값만 찾기로 골라 분석하지 않는 부분', items: scope.skipped },
    { title: '숨겨져 있지만 읽어서 보내는 시트', items: scope.hidden },
    { title: '너무 커서 분석이 거절될 수 있는 자료', items: scope.oversized },
  ].filter((x) => x.items.length);
  return (
    <section className="send-scope" aria-label="AI에 보내는 범위">
      <b>
        보내는 범위 · 문서 {scope.documents}개 {scope.characters.toLocaleString('ko-KR')}자
        {scope.sent < scope.characters && ' 중 ' + scope.sent.toLocaleString('ko-KR') + '자'} ·
        이미지 {scope.images}장{scope.parts > 1 && ' · ' + scope.parts + '묶음으로 나눠 분석'}
      </b>
      {saving && (
        <p>
          {saving.names.join(', ')}에 결정이 없다면 자료 목록에서 ‘값만 찾기’를 고르세요.{' '}
          {saving.now}묶음이 {saving.then}묶음으로 줄어 분석이 빨라지고 합치다 실패할 일이
          줄어듭니다.
        </p>
      )}
      {scope.skipped.length > 0 && (
        <p>
          일부 범위만 분석합니다. 빠진 줄에 있는 결정이나 반대 내용은 찾지 못하며, 시연본과 전달
          자료에도 일부 범위만 분석했다고 표시합니다.
        </p>
      )}
      {missing.map(({ title, items }) => (
        <div key={title}>
          <p>
            {title} {items.length}건
          </p>
          <ul>
            {items.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
