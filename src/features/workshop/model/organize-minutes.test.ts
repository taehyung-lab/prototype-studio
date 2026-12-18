import { describe, expect, it } from 'vitest';
import { inDemo, keyedPoints } from './requirements';
import { makeMeeting, type Meeting, type Source } from './meeting';
import { evidenceLine, numberedSources, organizeMinutes, parseTeams } from './organize-minutes';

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
const result = {
  title: '환불',
  summary: '요약',
  tasks: '',
  questions: '',
  points: [
    { id: '', text: '선택한 건 일괄 승인', refs: ['S2:1'] },
    { id: '', text: '고를 때 합계 표시', refs: ['S1:1'] },
    { id: '', text: '승인 후 알림', refs: ['S1:9'] },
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
    const sent = numberedSources(mixed);
    expect(sent).toContain('S3 · 회의록 · 2차 · 2차 회의록');
    const lines = sent.split('\n').filter((line) => /^S\d+:\d+ /.test(line));
    expect(lines).toHaveLength(4);
    for (const line of lines) {
      const [ref, ...text] = line.split(' ');
      expect(evidenceLine(mixed, ref!)).toBe(text.join(' '));
    }
  });

  it('원문 줄마다 자료 번호와 줄 번호를 붙이고, 빈 줄도 번호를 차지한다', () => {
    const text = numberedSources(sources);
    expect(text).toContain('S1:1 운영팀 김가상: 고를 때 합계를 보고 싶어요.');
    expect(text).toContain('S1:3 개발팀 박가상: 승인 창에서 보여 줄게요.');
    expect(text).toContain('S2 · 합의서 · 1차');
    expect(evidenceLine(sources, 'S1:3')).toBe('개발팀 박가상: 승인 창에서 보여 줄게요.');
    expect(evidenceLine(sources, 'S1:2')).toBeUndefined();
    expect(evidenceLine(sources, 'S1:9')).toBeUndefined();
  });

  it('없는 줄을 가리키는 근거는 버리고, 합의서 줄이 없는 요구사항은 후보로 표시한다', () => {
    const notes = organizeMinutes(meeting(), result, false);
    expect(notes.points).toEqual([
      { id: 'R1', text: '선택한 건 일괄 승인', refs: ['S2:1'], candidate: false },
      { id: 'R2', text: '고를 때 합계 표시', refs: ['S1:1'], candidate: true },
      { id: 'R3', text: '승인 후 알림', refs: [], candidate: true },
    ]);
  });

  it('합의서가 없으면 합의 여부를 판정하지 않는다', () => {
    const m = meeting({ sources: [sources[0]!] });
    const notes = organizeMinutes(m, { ...result, points: result.points.slice(1, 2) }, false);
    expect(notes.points[0]!.candidate).toBe(false);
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
          { id: 'R2', text: '선택 즉시 합계 표시', refs: ['S1:1'] },
          { id: 'R9', text: '없는 키', refs: [] },
          { id: '', text: '승인 후 알림', refs: [] },
        ],
      },
      true
    );
    expect(again.points.map((p) => [p.id, p.text])).toEqual([
      ['R2', '선택 즉시 합계 표시'],
      ['R4', '없는 키'],
      ['R5', '승인 후 알림'],
    ]);
  });

  it('개발자가 시연에 넣은 후보는 다시 정리해도 같은 키로 남으면 포함을 유지한다', () => {
    const m = meeting({
      points: [
        { id: 'R1', text: '선택한 건 일괄 승인', refs: ['S2:1'], candidate: false },
        { id: 'R2', text: '고를 때 합계 표시', refs: ['S1:1'], candidate: true, included: true },
      ],
    });
    const points = [
      { id: 'R1', text: '선택한 건 일괄 승인', refs: ['S2:1'] },
      { id: 'R2', text: '고를 때 합계 표시', refs: ['S1:1'] },
    ];
    const again = organizeMinutes(m, { ...result, points }, true);
    expect(again.points[1]).toEqual({
      id: 'R2',
      text: '고를 때 합계 표시',
      refs: ['S1:1'],
      candidate: true,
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
