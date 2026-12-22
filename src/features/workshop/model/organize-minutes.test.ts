import { analysisParts } from './analysis-parts';
import { describe, expect, it } from 'vitest';
import { inDemo, keyedPoints, upgradeMeeting } from './requirements';
import { makeMeeting, type Meeting, type Source } from './meeting';
import type { AgreementState } from './agreement';
import type { z } from 'zod';
import type { minutes } from './ai-schema';
type Minutes = z.infer<typeof minutes>;
import {
  evidenceLine,
  inAgreementDoc,
  organizeMinutes,
  parseTeams,
  sessionOf,
} from './organize-minutes';

// 가상 환불 회의: 1번 자료는 회의록, 2번 자료는 합의서.
const sources: Source[] = [
  {
    name: '회의 내용',
    kind: '회의록',
    round: 1,
    body: '운영팀 김가상: 고를 때 합계를 보고 싶어요.\n\n개발팀 박가상: 승인 창에서 보여 줄게요.\n마케팅팀 이가상: 알림도 있으면 좋겠어요.',
  },
  { name: '합의서', kind: '합의서', round: 1, body: '1. 선택한 건을 한 번에 승인한다.' },
];
function meeting(extra: Partial<Meeting> = {}): Meeting {
  return {
    ...makeMeeting('가상 환불', '2026-12-18', sources),
    teams: parseTeams('운영팀: 김가상\n개발팀: 박가상, 최가상'),
    ...extra,
  };
}
const noPlan = { state: '' as const, note: '', refs: [] };
function point(
  text: string,
  refs: string[],
  status: AgreementState,
  extra: { id?: string; owner?: string; plan?: Minutes['points'][number]['plan'] } = {}
) {
  return { id: '', text, refs, status, owner: '', plan: noPlan, ...extra };
}
const result: Minutes = {
  title: '환불',
  summary: '요약',
  tasks: '',
  questions: '',
  points: [
    point('선택한 건 일괄 승인', ['S2:1'], '합의'),
    point('고를 때 합계 표시', ['S1:1'], '요청 기록'),
    point('승인 후 알림', ['S1:9'], '합의'),
  ],
  teams: [
    { team: '운영팀', items: [{ text: '고를 때 합계', refs: ['S1:1'] }] },
    { team: '마케팅팀', items: [{ text: '알림', refs: ['S1:4'] }] },
    { team: '개발팀', items: [{ text: '승인 창 합계', refs: ['S1:3', 'S3:1'] }] },
  ],
};

describe('AI 회의 정리 반영', () => {
  it('본문 없는 링크 자료가 중간에 있어도 AI에 보낸 줄 번호와 앱이 찾는 근거 줄이 같다', () => {
    const mixed: Source[] = [
      sources[0]!,
      { name: '노션 링크', body: '', link: 'https://example.com/doc', round: 1 },
      { name: '2차 회의록', kind: '회의록', round: 2, body: '운영팀 김가상: 사유도 적고 싶어요.' },
    ];
    const sent = analysisParts(mixed)[0]!.sources;
    expect(sent).toContain('S3 · 회의록 · 2차 · 2차 회의록');
    const lines = sent.split('\n').filter((line) => /^S\d+:\d+ /.test(line));
    expect(lines).toHaveLength(4);
    for (const line of lines) {
      const [ref, ...text] = line.split(' ');
      expect(evidenceLine(mixed, ref!)).toBe(text.join(' '));
    }
  });

  it('원문 줄마다 자료 번호와 줄 번호를 붙이고, 빈 줄도 번호를 차지한다', () => {
    const text = analysisParts(sources)[0]!.sources;
    expect(text).toContain('S1:1 운영팀 김가상: 고를 때 합계를 보고 싶어요.');
    expect(text).toContain('S1:3 개발팀 박가상: 승인 창에서 보여 줄게요.');
    expect(text).toContain('S2 · 합의서 · 1차');
    expect(evidenceLine(sources, 'S1:3')).toBe('개발팀 박가상: 승인 창에서 보여 줄게요.');
    expect(evidenceLine(sources, 'S1:2')).toBeUndefined();
    expect(evidenceLine(sources, 'S1:9')).toBeUndefined();
  });

  it('없는 줄을 가리키는 근거는 버리고, 근거 줄이 남지 않은 합의는 미확정으로 낮춘다', () => {
    const notes = organizeMinutes(meeting(), result, false);
    expect(notes.points).toEqual([
      { id: 'R1', text: '선택한 건 일괄 승인', refs: ['S2:1'], status: '합의' },
      { id: 'R2', text: '고를 때 합계 표시', refs: ['S1:1'], status: '요청 기록' },
      { id: 'R3', text: '승인 후 알림', refs: [], status: '미확정' },
    ]);
  });

  it('합의와 방향만 합의만 시연에 기본으로 넣고, 나머지는 개발자가 넣을 때만 넣는다', () => {
    const states: AgreementState[] = ['합의', '방향만 합의', '미확정', '요청 기록', '확인·공유'];
    const points = states.map((status) => ({ id: 'R1', text: status, status }));
    expect(points.filter(inDemo).map((p) => p.status)).toEqual(['합의', '방향만 합의']);
    expect(inDemo({ id: 'R1', text: '', status: '미확정', included: true })).toBe(true);
    // 직접 쓴 요구사항은 상태가 없고 합의로 본다.
    expect(inDemo({ id: 'R1', text: '직접 쓴 항목' })).toBe(true);
  });

  it('다음 담당은 참석 팀이거나 참석 팀끼리의 조합만 쓰고, 그 밖의 이름은 팀 확인 필요로 둔다', () => {
    const owners = ['개발팀', '운영팀·개발팀', '운영팀, 개발팀', '조가상 매니저', '임원', ''];
    const notes = organizeMinutes(
      meeting(),
      { ...result, points: owners.map((owner) => point('항목', ['S1:1'], '미확정', { owner })) },
      false
    );
    expect(notes.points.map((p) => p.owner)).toEqual([
      '개발팀',
      '운영팀·개발팀',
      '운영팀·개발팀',
      '팀 확인 필요',
      '팀 확인 필요',
      undefined,
    ]);
    const open = organizeMinutes(
      meeting({ teams: [] }),
      { ...result, points: [point('항목', ['S1:1'], '미확정', { owner: '임원' })] },
      false
    );
    expect(open.points[0]!.owner).toBe('임원');
  });

  it('개발 기획 대조는 개발 기획 자료가 있을 때만 남기고, 기획 줄을 근거로 대지 못하면 확인 안 됨으로 둔다', () => {
    const plan = (state: '반영' | '일부·차이', refs: string[]) => ({ state, note: '메모', refs });
    const points = [
      point('일괄 승인', ['S2:1'], '합의', { plan: plan('반영', ['S3:1']) }),
      point('합계 표시', ['S1:1'], '합의', { plan: plan('일부·차이', ['S1:1']) }),
      point('알림', ['S1:1'], '합의'),
    ];
    const withoutPlan = organizeMinutes(meeting(), { ...result, points }, false);
    expect(withoutPlan.points.map((p) => p.plan)).toEqual([undefined, undefined, undefined]);
    const planned = organizeMinutes(
      meeting({
        sources: [
          ...sources,
          { name: '기능 정의', kind: '개발 기획', round: 1, body: '일괄 승인 버튼을 둔다.' },
        ],
      }),
      { ...result, points },
      false
    );
    expect(planned.points.map((p) => p.plan)).toEqual([
      { state: '반영', note: '메모', refs: ['S3:1'] },
      { state: '확인 안 됨', note: '메모', refs: [] },
      undefined,
    ]);
  });

  it('근거 줄의 회차는 위쪽의 가장 가까운 회차 제목에서 찾고, 문장 속 공연 회차는 제목으로 보지 않는다', () => {
    const workshop: Source = {
      name: '워크숍 회의록',
      kind: '회의록',
      round: 1,
      body: [
        '10월 14일(수) - 워크샵 1회차 (주제: 메뉴)',
        '합의 사항: 메뉴를 공연 중심으로 바꾼다.',
        '10월 16일(금) - 워크샵 3회차 (주제: 관리)',
        '3회차 회의 종합',
        '10월 19일(월) 4회차 워크샵에서는 남은 내용을 이어서 본다.',
        '1일 2회차 공연은 1회차 종료 후 수동으로 종료한다.',
        '10월 22일(목) - 워크샵 7회차 (주제: 결제)',
        '3회차에서 정한 대로 결제 수단은 유지한다.',
        '3회차 때 정한 순서도 그대로 둔다.',
        '합의 사항: 결제 화면은 한 번에 보여 준다.',
      ].join('\n'),
    };
    const list = [workshop, sources[1]!, { ...sources[0]!, round: 2 }];
    expect(sessionOf(list, 'S1:2')).toBe('1회차');
    expect(sessionOf(list, 'S1:5')).toBe('3회차');
    expect(sessionOf(list, 'S1:6')).toBe('3회차');
    // 7회차 본문이 '3회차에서…'로 시작해도 아래 줄은 7회차다.
    expect(sessionOf(list, 'S1:10')).toBe('7회차');
    expect(sessionOf(list, 'S2:1')).toBe('합의서');
    expect(sessionOf(list, 'S3:1')).toBe('2차');
    expect(sessionOf(list, 'S9:1')).toBeUndefined();
    expect(inAgreementDoc(list, ['S1:2', 'S2:1'])).toBe(true);
    expect(inAgreementDoc(list, ['S1:2'])).toBe(false);
  });

  it('이전 형식의 후보 표시(candidate)는 합의 상태로 읽는다', () => {
    const legacy = meeting({
      points: [
        { id: 'R1', text: '일괄 승인', candidate: false },
        { id: 'R2', text: '합계 표시', candidate: true, included: true },
      ] as unknown as Meeting['points'],
    });
    const upgraded = upgradeMeeting(legacy);
    expect(upgraded.points).toEqual([
      { id: 'R1', text: '일괄 승인', status: '합의' },
      { id: 'R2', text: '합계 표시', status: '미확정', included: true },
    ]);
    expect(upgraded.points.filter(inDemo).map((p) => p.id)).toEqual(['R1', 'R2']);
  });

  it('등록한 참석 팀 순서로 칸을 만들고, 등록하지 않은 팀은 팀 확인 필요로 옮긴다', () => {
    const { teamNotes } = organizeMinutes(meeting(), result, false);
    expect(teamNotes.map((t) => t.team)).toEqual(['운영팀', '개발팀', '팀 확인 필요']);
    expect(teamNotes[1]!.items).toEqual([{ text: '승인 창 합계', refs: ['S1:3'] }]);
    expect(teamNotes[2]!.items).toEqual([{ text: '마케팅팀 · 알림', refs: ['S1:4'] }]);
  });

  it('AI가 이미 팀 확인 필요로 분류한 발언은 팀 이름을 덧붙이지 않는다', () => {
    const { teamNotes } = organizeMinutes(
      meeting(),
      {
        ...result,
        teams: [{ team: '팀 확인 필요', items: [{ text: '필터 제안', refs: ['S1:1'] }] }],
      },
      false
    );
    expect(teamNotes.at(-1)).toEqual({
      team: '팀 확인 필요',
      items: [{ text: '필터 제안', refs: ['S1:1'] }],
    });
  });

  it('참석 팀을 적지 않으면 AI가 찾은 팀 이름을 그대로 쓴다', () => {
    const { teamNotes } = organizeMinutes(meeting({ teams: [] }), result, false);
    expect(teamNotes.map((t) => t.team)).toEqual(['운영팀', '마케팅팀', '개발팀']);
  });

  it('다시 정리할 때 기존 키는 유지하고 새 요구사항은 지운 키 뒤 번호를 받는다', () => {
    const m = meeting({
      points: keyedPoints(['선택한 건 일괄 승인', '승인 창 합계 표시', '지운 요구사항'], []).slice(
        0,
        2
      ),
      versions: [
        {
          notes: {
            title: '',
            date: '',
            summary: '',
            tasks: '',
            questions: '',
            points: keyedPoints(['a', 'b', 'c'], []),
          },
          request: '',
          kind: 'check',
          live: false,
          revision: 1,
        },
      ],
    });
    const again = organizeMinutes(
      m,
      {
        ...result,
        points: [
          point('선택 즉시 합계 표시', ['S1:1'], '합의', { id: 'R2' }),
          point('없는 키', [], '미확정', { id: 'R9' }),
          point('승인 후 알림', [], '미확정'),
        ],
      },
      true
    );
    expect(again.points.map((p) => [p.id, p.text])).toEqual([
      ['R2', '선택 즉시 합계 표시'],
      ['R4', '없는 키'],
      ['R5', '승인 후 알림'],
      ['R1', '선택한 건 일괄 승인'],
    ]);
  });

  it('개발자가 직접 고친 합의 상태와 다음 담당은 다시 정리해도 같은 키로 남으면 유지한다', () => {
    const m = meeting({
      points: [
        {
          id: 'R2',
          text: '고를 때 합계 표시',
          refs: ['S1:1'],
          status: '합의',
          owner: '운영팀',
          decidedByDeveloper: true,
        },
        { id: 'R3', text: '승인 후 알림', refs: ['S1:4'], status: '미확정' },
      ],
    });
    const points = [
      point('고를 때 합계 표시', ['S1:1'], '요청 기록', { id: 'R2', owner: '개발팀' }),
      point('승인 후 알림', ['S1:4'], '요청 기록', { id: 'R3', owner: '개발팀' }),
    ];
    const again = organizeMinutes(m, { ...result, points }, true);
    expect(again.points.map((p) => [p.id, p.status, p.owner])).toEqual([
      ['R2', '합의', '운영팀'],
      ['R3', '요청 기록', '개발팀'],
    ]);
    expect(again.points[0]!.decidedByDeveloper).toBe(true);
    expect(again.points.filter(inDemo).map((p) => p.id)).toEqual(['R2']);
  });

  it('개발자가 시연에 넣은 기본 제외 항목은 다시 정리해도 같은 키로 남으면 포함을 유지한다', () => {
    const m = meeting({
      points: [
        { id: 'R1', text: '선택한 건 일괄 승인', refs: ['S2:1'], status: '합의' },
        {
          id: 'R2',
          text: '고를 때 합계 표시',
          refs: ['S1:1'],
          status: '요청 기록',
          included: true,
        },
      ],
    });
    const points = [
      point('선택한 건 일괄 승인', ['S2:1'], '합의', { id: 'R1' }),
      point('고를 때 합계 표시', ['S1:1'], '요청 기록', { id: 'R2' }),
    ];
    const again = organizeMinutes(m, { ...result, points }, true);
    expect(again.points[1]).toEqual({
      id: 'R2',
      text: '고를 때 합계 표시',
      refs: ['S1:1'],
      status: '요청 기록',
      included: true,
    });
    expect(again.points.filter(inDemo).map((p) => p.id)).toEqual(['R1', 'R2']);
    // 처음부터 다시 정리하면 기존 선택은 쓰지 않는다.
    const fresh = organizeMinutes(m, { ...result, points }, false);
    expect(fresh.points.filter(inDemo).map((p) => p.id)).toEqual(['R1']);
  });

  it('참석 팀은 한 줄에 한 팀, 콜론 뒤에 쉼표로 사람을 적는다', () => {
    expect(parseTeams(' 운영팀 : 김가상, 박가상 \n\n개발팀')).toEqual([
      { name: '운영팀', people: ['김가상', '박가상'] },
      { name: '개발팀', people: [] },
    ]);
  });
});
