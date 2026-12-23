import { describe, expect, it } from 'vitest';
import { countMaterials, paragraphs, planMaterial, toUnits } from './materials';
import { PlanFormatError, readPlanFile } from './plan-file';

const png = 'data:image/png;base64,AAAA';
const stamp = { author: '가', createdAt: '2026-01-01', editedAt: null };
const answer = (content: string, isAccepted = false, imageUrl = '') => ({
  id: 'a',
  content,
  imageUrl,
  isAccepted,
  ...stamp,
});
const question = (title: string, answers: ReturnType<typeof answer>[] = []) => ({
  id: 'q',
  role: '운영',
  pinX: 12.4,
  pinY: 30,
  area: null,
  title,
  content: title + ' 내용',
  imageUrl: '',
  status: answers.length ? 'RESOLVED' : 'OPEN',
  answers,
  ...stamp,
});
const image = (name: string, questions: ReturnType<typeof question>[] = []) => ({
  id: 'i',
  name: name + '.png',
  src: png + name,
  figmaUrl: '',
  descriptions: [
    {
      id: 'd',
      num: 1,
      title: '1',
      content: name + ' 설명',
      versionLabel: 'v1',
      labelPos: null,
      ...stamp,
    },
  ],
  questions,
});
const spec = (title: string, images: ReturnType<typeof image>[]) => ({
  id: 's',
  code: 'A-1',
  group: '예약',
  title,
  status: 'DRAFT',
  currentVersionLabel: 'v1',
  figmaUrl: '',
  policySummary: '',
  updatedAt: '',
  images,
  comments: [],
  versions: [],
  statusLogs: [{ id: 'l' }],
});
const file = () => ({
  docTitle: '예약 기획안',
  figmaToken: '비밀',
  specs: [
    spec('예약 목록', [
      image('목록', [question('검색 기준', [answer('이름으로 찾는다', true, png + '답')])]),
      image('빈 상태'),
    ]),
    spec('예약 등록', [image('등록', [question('마감')])]),
  ],
});
const read = async (raw: unknown) => {
  const { plan } = readPlanFile(JSON.stringify(raw));
  return planMaterial(plan, async (src) => [src.slice(png.length)]);
};

describe('기획안 JSON 읽기', () => {
  it('화면, 그림, 설명, 질문, 답변의 수가 원본과 같고 모두 AI에 보낼 묶음에 있다', async () => {
    const material = await read(file());
    expect(countMaterials([material])).toEqual({
      screens: 3,
      pictures: 4,
      descriptions: 3,
      questions: 2,
      answers: 1,
      texts: 0,
    });
    const units = toUnits([material]);
    const text = units.map((u) => u.text).join('\n');
    for (const part of ['목록 설명', '빈 상태 설명', '등록 설명', '검색 기준 내용', '마감 내용'])
      expect(text).toContain(part);
    expect(text).toContain('채택된 답변(첨부 그림 있음): 이름으로 찾는다');
    expect(text).toContain('시안의 가로 12% 세로 30%');
    expect(units.flatMap((u) => u.refs)).toEqual([
      'a1i1d1',
      'a1i1q1',
      'a1i2d1',
      'a2i1d1',
      'a2i1q1',
    ]);
    // 답변에 붙은 그림은 그 질문의 번호로 이어진다.
    expect(units.flatMap((u) => u.pictures)).toContainEqual({ of: 'a1i1q1', name: '답' });
  });
  it('접속 토큰은 자료에 남지 않고, 변경 이력은 수로 알린다', async () => {
    const raw = file();
    expect(JSON.stringify(await read(raw))).not.toContain('비밀');
    expect(readPlanFile(JSON.stringify(raw))).toMatchObject({ history: 2, unknown: [] });
  });
  it('있어야 할 항목이 없으면 어디가 다른지 알리고 받지 않는다', () => {
    const raw = file();
    delete (raw.specs[1]!.images[0] as Partial<ReturnType<typeof image>>).questions;
    expect(() => readPlanFile(JSON.stringify(raw))).toThrow(PlanFormatError);
    expect(() => readPlanFile(JSON.stringify(raw))).toThrow('specs.[2].images.[1].questions');
    expect(() => readPlanFile('{"rows":[]}')).toThrow('지원하지 않는 JSON 양식');
    expect(() => readPlanFile('{"rows":')).toThrow('읽을 수 없습니다');
  });
  it('처음 보는 항목과 읽지 않는 내용은 조용히 버리지 않는다', () => {
    const raw = file();
    Object.assign(raw.specs[0]!.images[0]!.questions[0]!, { attachments: ['x'] });
    raw.specs[1]!.comments = [{}] as never[];
    expect(readPlanFile(JSON.stringify(raw)).unknown).toEqual([
      '처음 보는 항목 specs[].images[].questions[].attachments',
      '예약 등록 · comments 1건',
    ]);
  });
});
describe('묶음 나누기', () => {
  it('그림이 많으면 나누되 한 화면의 그림과 글은 같은 묶음에 두고, 번호가 겹치지 않는다', async () => {
    const raw = file();
    raw.specs = [
      spec(
        '많음',
        Array.from({ length: 60 }, (_, i) => image('화면' + i))
      ),
    ];
    const units = toUnits([await read(raw), { type: 'text', name: '요약', body: '가\n\n나' }]);
    expect(units.map((u) => [u.id, u.screens.length])).toEqual([
      ['a1', 24],
      ['a2', 24],
      ['a3', 12],
      ['b1', 0],
    ]);
    const refs = units.flatMap((u) => u.refs);
    expect(new Set(refs).size).toBe(refs.length);
    expect(units.every((u) => u.pictures.every((p) => u.screens.some((s) => s.id === p.of)))).toBe(
      true
    );
  });
  it('다음 회차 자료는 앞 자료 다음 번호를 쓴다', () => {
    expect(toUnits([{ type: 'text', name: '2차', body: '가' }], 27)[0]!.refs).toEqual(['abp1']);
  });
  it('글은 빈 줄에서 나누고 한 줄도 버리지 않는다', () => {
    const body = '첫 줄\n둘째 줄\n\n' + '긴 줄'.repeat(200) + '\n' + '다음'.repeat(200);
    expect(paragraphs(body)).toHaveLength(3);
    expect(paragraphs(body).join('\n').split('\n')).toEqual(body.split('\n').filter(Boolean));
  });
});
