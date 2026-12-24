import type { DemoVersion, DemoWork } from './demo';

export const minutes = (ms: number) =>
  ms < 60000
    ? Math.round(ms / 1000) + '초'
    : Math.floor(ms / 60000) + '분 ' + Math.round((ms % 60000) / 1000) + '초';
export const workText = (w: DemoWork) =>
  w.state === 'stopped'
    ? (w.problem ?? '멈췄습니다.')
    : w.step + (w.total ? ` ${w.done}/${w.total}` : '');
/** 원본과 이어진 수. 모자라면 빠진 수를 말한다. */
export function countText({
  refs,
  linked,
  screens,
  placed,
  problems,
  unsure,
}: DemoVersion['counts']) {
  const part = (name: string, got: number, all: number) =>
    `${name} ${got}/${all}` + (got < all ? `(${all - got}건 빠짐)` : '');
  return [
    ...(screens ? [part('시안', placed, screens)] : []),
    ...(refs ? [part('질문·설명', linked, refs)] : []),
    problems ? '확인할 곳 ' + problems + '건' : '찾은 문제 없음',
    ...(unsure === undefined
      ? ['시안과 맞춰 보지 않은 버전']
      : unsure
        ? ['앱이 확인하지 못한 것 ' + unsure + '건']
        : []),
  ].join(' · ');
}
