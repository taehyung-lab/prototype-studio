import { describe, expect, it } from 'vitest';
import { makeMeeting, version, type Meeting } from './meeting';
import { storedMeeting } from './stored-meeting';

describe('로컬 DB 저장 형태', () => {
  it('앱이 만든 회의는 저장 확인을 거쳐도 값이 하나도 바뀌지 않는다', () => {
    const base = makeMeeting('가상 반품', '2026-12-18', [
      { name: '회의 내용', body: '운영팀 김가상: 합계를 보고 싶어요.', kind: '회의록', round: 1 },
      { name: '반품 합의서.txt', body: '1. 여러 건을 한 번에 승인한다.', kind: '합의서', round: 1 },
      { name: '노션', body: '', link: 'https://example.com/doc', round: 1 },
    ]);
    const m: Meeting = {
      ...base,
      stamp: 3,
      teams: [{ name: '운영팀', people: ['김가상'] }],
      points: [
        { id: 'R1', text: '여러 건 일괄 승인', refs: ['S2:1'], candidate: false },
        { id: 'R2', text: '고를 때 합계 표시', refs: ['S1:1'], candidate: true, included: true },
      ],
      teamNotes: [{ team: '운영팀', items: [{ text: '합계를 보고 싶음', refs: ['S1:1'] }] }],
    };
    const v = version(m, '', 'check', false);
    const stored: Meeting = {
      ...m,
      versions: [{ ...v, checks: { R1: { state: '다르게 됨', note: '합계가 0원으로만 보임' } } }],
    };
    expect(storedMeeting.parse(structuredClone(stored))).toEqual(stored);
  });
});
