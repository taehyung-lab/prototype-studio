import { describe, expect, it } from 'vitest';
import type { Meeting, Version } from './meeting';
import {
  addPoint,
  keyedPoints,
  requirementLinks,
  unknownKeys,
  upgradeMeeting,
} from './requirements';

const notes = (texts: string[], ids: string[]) => ({
  title: '환불 관리 개선',
  date: '2026-12-17',
  summary: '',
  tasks: '',
  questions: '',
  points: texts.map((text, i) => ({ id: ids[i]!, text })),
});
const item = (id: string, label: string, point: number | string) => ({
  id,
  type: 'output' as const,
  label,
  value: '',
  required: false,
  point,
});
const go = { id: 'go', type: 'button' as const, label: '승인', value: '1', required: false };

// 순번으로 저장하던 이전 형식: 요구사항 id는 UUID, 화면 요소는 몇 번째 요구사항인지만 안다.
function storedBeforeKeys(): Meeting {
  const v1Notes = notes(
    ['선택한 건 일괄 승인', '승인 창 합계 표시'],
    ['uuid-approve', 'uuid-total']
  );
  const v1 = {
    notes: v1Notes,
    request: '',
    kind: 'check',
    live: false,
    revision: 1,
    design: {
      summary: '최초',
      accent: '#174399',
      screens: [{ title: '환불', items: [{ ...go, point: 1 }, item('total', '합계', 2)] }],
    },
  } as unknown as Version;
  const v2Notes = notes(
    ['선택 즉시 합계 표시', '선택한 건 일괄 승인', '승인 창 합계 표시'],
    ['uuid-live', 'uuid-approve', 'uuid-total']
  );
  const v2 = {
    notes: v2Notes,
    request: '',
    kind: 'check',
    live: false,
    revision: 2,
    layout: {
      summary: '자유',
      html: '<section data-screen="a"><output data-point="3" id="sum">합계</output><button data-go="a" data-point="0">승인</button></section>',
      css: '',
    },
    source: '<html>data-point="3"</html>',
  } as Version;
  return {
    ...v2Notes,
    id: 'refund',
    sources: [],
    revision: 2,
    stamp: 3,
    comments: [],
    versions: [v1, v2],
  };
}

describe('요구사항 고정 키', () => {
  it('이전 형식을 읽으면 같은 요구사항은 모든 버전에서 같은 키를 받는다', () => {
    const m = upgradeMeeting(storedBeforeKeys());
    const [v1, v2] = m.versions;
    expect(v1!.notes.points.map((p) => p.id)).toEqual(['R1', 'R2']);
    expect(v2!.notes.points.map((p) => p.id)).toEqual(['R3', 'R1', 'R2']);
    expect(m.points.map((p) => p.id)).toEqual(['R3', 'R1', 'R2']);
  });

  it('이전 순번은 그 버전이 만들어질 때의 요구사항 목록으로 변환한다', () => {
    const m = upgradeMeeting(storedBeforeKeys());
    const [v1, v2] = m.versions;
    expect(requirementLinks(v1!).get('R2')).toEqual(['total · 합계']);
    expect(requirementLinks(v2!).get('R2')).toEqual(['sum · 합계']);
    expect(requirementLinks(v2!).has('R3')).toBe(false);
    expect(v2!.layout!.html).not.toContain('data-point="0"');
    expect(v2!.source).toBeUndefined();
  });

  it('이미 변환한 회의는 다시 읽어도 바뀌지 않는다', () => {
    const once = upgradeMeeting(storedBeforeKeys());
    expect(upgradeMeeting(once)).toEqual(once);
  });

  it('지운 요구사항의 키는 다시 쓰지 않는다', () => {
    const m = upgradeMeeting(storedBeforeKeys());
    const withoutR3 = m.points.filter((p) => p.id !== 'R3');
    expect(
      keyedPoints(['새 요구사항'], [...withoutR3, ...m.versions.flatMap((v) => v.notes.points)])
    ).toEqual([{ id: 'R4', text: '새 요구사항' }]);
  });

  it('자유 레이아웃이 목록에 없는 요구사항 키를 쓰면 그 키를 찾는다', () => {
    const v = {
      notes: notes(['승인 창 합계 표시'], ['R1']),
      request: '',
      kind: 'check',
      live: false,
      revision: 1,
      layout: {
        summary: '자유',
        html: '<section data-screen="a"><output data-point="R1">합계</output><button data-go="a" data-point="R9">승인</button></section>',
        css: '',
      },
    } as Version;
    expect(unknownKeys(v, v.notes.points)).toEqual(['R9']);
  });

  it('고정된 예시 화면은 연결을 짐작하지 않고, 점검표 예시는 요구사항마다 한 줄과 연결한다', () => {
    const base = notes(['승인 창 합계 표시', '선택 즉시 합계 표시'], ['R1', 'R2']);
    const refund = {
      notes: base,
      request: '',
      kind: 'refund',
      live: false,
      revision: 1,
    } as Version;
    expect(requirementLinks(refund).size).toBe(0);
    const check = { ...refund, kind: 'check' } as Version;
    expect(requirementLinks(check).get('R2')).toEqual(['요구사항 2']);
  });
  it('한 번 수정할 때 항목을 두 번 추가해도, 지운 마지막 키 뒤에도 서로 다른 새 키를 받는다', () => {
    const m = upgradeMeeting(storedBeforeKeys());
    const editing = m.points.filter((p) => p.id !== 'R3');
    const once = addPoint(m, editing);
    const twice = addPoint(m, once);
    expect(twice.map((p) => p.id)).toEqual(['R1', 'R2', 'R4', 'R5']);
  });
  it('상태만 저장한 확인 기록은 메모 없는 기록으로 읽고, 줄바꿈으로 나뉜 예전 속성도 변환한다', () => {
    const stored = storedBeforeKeys();
    stored.versions[0]!.checks = { R2: '빠짐' } as never;
    stored.versions[1]!.layout!.html = stored.versions[1]!.layout!.html.replace(
      ' data-point="3"',
      '\ndata-point="3"'
    );
    const m = upgradeMeeting(stored);
    expect(m.versions[0]!.checks).toEqual({ R2: { state: '빠짐' } });
    expect(requirementLinks(m.versions[1]!).get('R2')).toEqual(['sum · 합계']);
  });
});
