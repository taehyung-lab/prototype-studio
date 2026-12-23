import { useMemo } from 'react';
import { Checkbox } from '@/shared/ui/checkbox';
import type { Source } from '../model/meeting';
import { areasOf } from '../model/source-areas';

const examples = 3;
/**
 * 문서의 시트마다 추천 용도와 보낼 범위. 표가 있는 시트는 값만 찾기로 고를 수 있고, 고르지 않으면 모두 분석한다.
 * 추천은 모양만 본 것이므로 단서 없이 적힌 결정은 빠질 수 있다고 알린다.
 */
export function MaterialAreas({
  source,
  change,
}: {
  source: Source;
  change: (lookup: string[]) => void;
}) {
  const areas = useMemo(() => areasOf(source), [source]);
  const lines = useMemo(() => source.body.split('\n'), [source.body]);
  const shown = areas.filter((a) => a.values.length || a.hidden);
  if (!shown.length) return null;
  const lookup = source.lookup ?? [];
  return (
    <ul className="material-areas" aria-label={source.name + ' 용도'}>
      {shown.map(({ name, hidden, purpose, values, kept }) => {
        const on = lookup.includes(name);
        return (
          <li key={name}>
            <b>
              {name || '문서 전체'} · {values.length ? purpose + ' 추천' : '모두 분석'}
              {hidden && ' · 숨김 시트(읽어서 보냄)'}
            </b>
            {values.length > 0 && (
              <>
                <label className="tools">
                  <Checkbox
                    checked={on}
                    onCheckedChange={(next) =>
                      change(next === true ? [...lookup, name] : lookup.filter((x) => x !== name))
                    }
                  />
                  {name || '이 문서'}의 표는 값만 찾기
                </label>
                <p>
                  {on
                    ? '반복 값 ' +
                      values.length.toLocaleString('ko-KR') +
                      '줄은 다른 자료에 이름이 나온 행만 보냅니다. 값처럼 적힌 결정은 놓칠 수 있고, 이 표에만 적힌 반대 내용을 모른 채 다른 자료의 내용이 합의로 정리될 수 있습니다.'
                    : '지금은 모두 분석합니다. 결정이 없는 번역·요금·코드 표일 때만 고르세요.'}
                </p>
                {kept.length > 0 && (
                  <p>
                    결정일 수 있어 항상 보내는 행 {kept.length}줄 ·{' '}
                    {kept
                      .slice(0, examples)
                      .map((n) => lines[n]!.replaceAll('\t', ' ').trim().slice(0, 60))
                      .join(' / ')}
                    {kept.length > examples && ' 외'}
                  </p>
                )}
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
