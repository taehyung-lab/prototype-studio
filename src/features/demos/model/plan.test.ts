import { expect, test } from 'vitest';
import type { Demo } from './demo';
import { answersText, openQuestions, planOf } from './plan';
import type { Action } from './screen-spec';

const item = (id: string, text: string) => ({
  id,
  kind: '버튼' as const,
  text,
  value: '',
  sample: false,
});
const act = (items: string[], over: Partial<Action>): Action => ({
  items,
  do: '저장',
  to: '',
  sets: [],
  basis: '이름',
  ref: '',
  quote: '',
  question: '',
  ...over,
});
const none = { conditions: [], unique: [], waiting: [], choices: [], enter: false };
const demo: Pick<Demo, 'screens' | 'items' | 'notes' | 'specs'> = {
  screens: [
    { id: 'loans', unit: 'a1', menu: '대출', title: '대출 목록', from: ['a1i1', 'a1i2'] },
    { id: 'members', unit: 'a2', menu: '회원', title: '회원 등록', from: ['a2i1'] },
  ],
  notes: [],
  items: {
    a1i1: [item('a1i1.1', '등록'), item('a1i1.2', '회원 보기')],
    a1i2: [item('a1i2.1', '저장'), item('a1i2.2', '등록'), item('a1i2.3', '더하기')],
    a2i1: [item('a2i1.1', '저장')],
  },
  specs: {
    a1: {
      ...none,
      actions: [
        // 같은 일을 하는 항목은 따로 적었어도 한 줄이다.
        act(['a1i1.1'], { do: '화면 열기', to: 'a1i2' }),
        act(['a1i2.2', 'a1i2.3'], { do: '화면 열기', to: 'a1i2' }),
        act(['a1i1.2'], { do: '화면 열기', to: 'a2i1', basis: '시안' }),
        act(['a1i2.1'], {
          basis: '글',
          ref: 'q1',
          to: 'a1i1',
          sets: [{ field: '상태 *', value: '대출중', ref: 'q1', quote: '' }],
        }),
      ],
      questions: [
        { items: ['a1i2.1'], question: '저장하면 어디로 가나요?' },
        { items: [], question: '연체료는 얼마인가요?' },
      ],
    },
    a2: {
      ...none,
      actions: [act(['a2i1.1'], {})],
      questions: [{ items: ['a2i1.1'], question: '저장한 뒤 어느 화면이 열리나요?' }],
    },
  },
};

test('화면마다 무엇을 누르면 무엇이 되는지와 까닭을 한 줄씩 적는다', () => {
  expect(planOf(demo)).toEqual({
    loans: [
      { what: '등록, 더하기', does: '같은 화면의 다른 상태 열기', because: '이름' },
      { what: '회원 보기', does: '‘회원 등록’ 화면 열기', because: '다른 시안' },
      { what: '저장', does: '저장 · 상태 = 대출중 → 같은 화면의 다른 상태', because: '글 q1' },
    ],
    members: [{ what: '저장', does: '저장', because: '이름' }],
  });
});
test('이름이 같은 항목의 물음을 모으고, 한 번에 많이 풀리는 것을 먼저 보인다', () => {
  const questions = openQuestions(demo);
  expect(questions).toEqual([
    {
      name: '저장',
      parts: [
        { question: '저장하면 어디로 가나요?', where: ['대출 목록'] },
        { question: '저장한 뒤 어느 화면이 열리나요?', where: ['회원 등록'] },
      ],
    },
    { name: '', parts: [{ question: '연체료는 얼마인가요?', where: [] }] },
  ]);
  // 한 번 답하면 묶음의 모든 물음에 적용되고, 따로 적은 답이 있으면 그 물음은 그 답이다.
  expect(answersText(questions, { 0: '목록으로 간다', '0.1': '회원 조회로 간다' })).toBe(
    '- [대출 목록] 저장하면 어디로 가나요? 답: 목록으로 간다\n- [회원 등록] 저장한 뒤 어느 화면이 열리나요? 답: 회원 조회로 간다'
  );
  expect(answersText(questions, {})).toBe('');
});
