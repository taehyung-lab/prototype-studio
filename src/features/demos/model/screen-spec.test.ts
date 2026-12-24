import { describe, expect, it } from 'vitest';
import {
  changeSpec,
  drawnRows,
  editDrawn,
  editsInRound,
  itemText,
  placeItems,
  soundHolds,
  soundSpec,
  type Action,
  type SpecEdits,
  type ViewLayout,
} from './screen-spec';
import type { Item } from './source';

/** 대출 목록(a1i1)과 등록(a1i2) 시안. */
const item = (id: string, kind: Item['kind'], text: string, value = '', rows: string[] = []) => ({
  id,
  kind,
  text,
  value,
  rows,
  sample: false,
});
const items: Record<string, Item[]> = {
  a1i1: [
    item('a1i1.1', '표의 열', '회원', '한서점', ['한서점', '윤책방']),
    item('a1i1.2', '표의 열', '대출정보', '', ['번호 : 1\n상태 : 연체', '번호 : 2\n상태 : 반납']),
    item('a1i1.3', '버튼', '등록'),
  ],
  a1i2: [
    item('a1i2.1', '입력칸', '회원/학번 *', '이름을 입력'),
    item('a1i2.2', '버튼', '저장'),
    item('a1i2.3', '버튼', '연장'),
  ],
};
const cell = (id: string, hint = false) =>
  ({ item: id, x: 0, w: 10, look: '보통', hint, tall: false }) as const;
const layout: Record<string, ViewLayout> = {
  a1i2: { popup: true, lines: [{ box: '본문', table: false, cells: [cell('a1i2.1', true)] }] },
};
const holds = {
  lists: [{ view: 'a1i1', of: '대출', items: ['a1i1.1', 'a1i1.2'] }],
  forms: [{ view: 'a1i2', of: '대출', mode: '등록' as const }],
};
const source = { q1: '저장하면 상태는 연체로 시작한다. 같은 학번은 다시 등록하지 못한다.' };
const act = (over: Partial<Action>): Action => ({
  items: [],
  do: '저장',
  to: '',
  sets: [],
  basis: '이름',
  ref: '',
  quote: '',
  question: '',
  ...over,
});
const answer = {
  actions: [
    act({ items: ['a1i1.3'], do: '화면 열기', to: 'a1i2' }),
    act({ items: ['a1i2.2'], to: 'a1i1' }),
    act({ items: ['a1i2.3'], do: '정해야 함', basis: '없음', question: '며칠 늘리나요?' }),
  ],
  conditions: [],
  unique: [],
  waiting: [],
  choices: [],
  enter: true,
};
const check = (over: Partial<Parameters<typeof soundSpec>[0]> = {}) =>
  soundSpec({ ...answer, ...over }, items, holds, new Set(['a1i1', 'a1i2']), source);
const doing = (spec: ReturnType<typeof check>, id: string) =>
  spec.actions.find((a) => a.items.includes(id))!;
const start = { field: '상태', value: '연체', ref: 'q1', quote: '상태는 연체로 시작' };

describe('설계서 검사', () => {
  it('바른 설계서는 그대로 두고, 정해야 할 것만 물음으로 남긴다', () => {
    const spec = check();
    expect(spec.actions).toEqual(answer.actions);
    expect(spec.questions).toEqual([{ items: ['a1i2.3'], question: '며칠 늘리나요?' }]);
  });
  it('일을 정하지 않은 버튼은 짐작하지 않고 묻는다', () => {
    const spec = check({ actions: answer.actions.slice(0, 2) });
    expect(doing(spec, 'a1i2.3').do).toBe('정해야 함');
    expect(spec.questions[0]!.question).toContain('연장');
  });
  it('원문에 없는 근거를 댄 일은 하지 않고 묻는다', () => {
    const wrong = act({ items: ['a1i2.3'], do: '값 바꾸기', basis: '글', ref: 'q1' });
    const spec = check({ actions: [{ ...wrong, quote: '7일 연장한다' }] });
    expect(doing(spec, 'a1i2.3').do).toBe('정해야 함');
    expect(doing(check({ actions: [{ ...wrong, quote: start.quote }] }), 'a1i2.3').do).toBe(
      '값 바꾸기'
    );
  });
  it('없는 시안으로 보내지 않는다. 열기는 묻고, 저장은 저장하되 갈 곳만 비운다', () => {
    const spec = check({
      actions: [
        act({ items: ['a1i1.3'], do: '화면 열기', to: 'z9' }),
        act({ items: ['a1i2.2'], to: 'z9', question: '저장한 뒤 어디로 가나요?' }),
      ],
    });
    expect(doing(spec, 'a1i1.3').do).toBe('정해야 함');
    expect(doing(spec, 'a1i2.2')).toMatchObject({ do: '저장', to: '' });
    expect(spec.questions.map((q) => q.question)).toContain('저장한 뒤 어디로 가나요?');
  });
  it('한 항목의 일은 한 번만 정한다', () => {
    const spec = check({ actions: [...answer.actions, act({ items: ['a1i2.2'], do: '삭제' })] });
    expect(spec.actions.filter((a) => a.items.includes('a1i2.2'))).toHaveLength(1);
  });
  it('정해지는 값은 그 값이 원문에 있을 때만 쓴다', () => {
    const save = (set: Partial<typeof start>) =>
      doing(
        check({ actions: [act({ items: ['a1i2.2'], sets: [{ ...start, ...set }] })] }),
        'a1i2.2'
      );
    expect(save({}).sets).toHaveLength(1);
    expect(save({ value: '새로 만들면 연체로 둔다' }).sets).toEqual([]);
    expect(save({ quote: '상태는 예약으로 시작' }).sets).toEqual([]);
    // 사람이 고르는 값은 근거가 없어도 된다.
    expect(save({ value: '', quote: '' }).sets).toHaveLength(1);
  });
  it('겹침을 막는 규칙은 근거와 그 값을 적는 칸이 모두 있어야 하고, 아니면 묻는다', () => {
    const rule = { view: 'a1i2', fields: ['학번'], ref: 'q1', quote: '같은 학번은 다시 등록하지' };
    expect(check({ unique: [rule] }).unique).toEqual([rule]);
    for (const wrong of [
      { ...rule, fields: ['좌석'] },
      { ...rule, quote: '같은 좌석은 막는다' },
    ]) {
      const spec = check({ unique: [wrong] });
      expect(spec.unique).toEqual([]);
      expect(spec.questions).toHaveLength(2);
    }
  });
  it('움직일 수 없는 규칙은 근거가 있는 것만 알린다', () => {
    const rule = { rule: '학번이 같으면 막는다', ref: 'q1', quote: '같은 학번은 다시' };
    expect(check({ waiting: [rule, { ...rule, quote: '매일 자동으로' }] }).waiting).toEqual([rule]);
  });
});
describe('설계서 고치기', () => {
  const none: SpecEdits = {
    actions: [],
    conditions: [],
    unique: [],
    waiting: [],
    choices: [],
    enter: false,
    notes: [],
    redo: [],
    texts: [],
    places: [],
  };
  const views = new Set(['a1i1', 'a1i2']);
  const change = (edits: Partial<SpecEdits>, before = check(), now = items) =>
    changeSpec({ ...none, ...edits }, before, now, holds, views, { 요청: '연장은 닫는다' });
  it('답에 없는 것은 앞의 근거를 다시 묻지 않고 그대로 둔다', () => {
    // 앞의 근거(q1)는 이번에 준 글에 없다.
    const before = check({
      actions: [act({ items: ['a1i2.2'], basis: '글', ref: 'q1', quote: start.quote })],
    });
    expect(change({}, before)).toEqual(before);
  });
  it('적은 항목만 바꾸고, 답한 물음은 지운다', () => {
    const spec = change({ actions: [act({ items: ['a1i2.3'], do: '닫기' })] });
    expect(doing(spec, 'a1i2.3').do).toBe('닫기');
    expect(doing(spec, 'a1i2.2').do).toBe('저장');
    expect(spec.questions).toEqual([]);
  });
  it('새로 생긴 버튼은 일을 정하지 않으면 묻고, 없어진 버튼은 설계서에서도 뺀다', () => {
    const now = { ...items, a1i2: [items.a1i2![1]!, item('n1.1', '버튼', '즉시 반납')] };
    const spec = change({}, check(), now);
    expect(spec.questions.map((q) => q.question)).toEqual([
      "'즉시 반납'을(를) 누르면 무엇을 하나요?",
    ]);
    expect(spec.actions.flatMap((a) => a.items).sort()).toEqual(['a1i1.3', 'a1i2.2', 'n1.1']);
  });
  it('전체를 다시 적겠다고 한 부분만 지울 수 있다', () => {
    const rule = { rule: '막는다', ref: 'q1', quote: '같은 학번은 다시' };
    const before = check({ waiting: [rule] });
    expect(change({}, before).waiting).toEqual([rule]);
    expect(change({ redo: ['waiting'] }, before).waiting).toEqual([]);
  });
  it('다음 회차는 정하지 않은 것을 정하되, 글로 합의한 동작과 보류한 근거는 쓰지 않는다', () => {
    const before = check({
      actions: [
        act({ items: ['a1i2.2'], basis: '글', ref: 'q1', quote: start.quote }),
        answer.actions[2]!,
      ],
    });
    const news = (over: Partial<Action>) =>
      editsInRound(
        {
          ...none,
          actions: [act({ do: '닫기', basis: '글', ref: 'r1', quote: '새 글', ...over })],
        },
        before,
        new Set(['r1'])
      );
    expect(news({ items: ['a1i2.3'] }).edits.actions).toHaveLength(1);
    expect(news({ items: ['a1i2.3'], ref: 'held' }).edits.actions).toEqual([]);
    const agreed = news({ items: ['a1i2.2'] });
    expect(agreed.edits.actions).toEqual([]);
    expect(agreed.said.join()).toContain('합의한 동작');
  });
  it('글자는 요청이나 자료에 있는 것으로만 바꾸고, 자리는 말한 항목 뒤로 옮긴다', () => {
    const drawn = {
      items,
      layout: {
        a1i2: {
          popup: true,
          lines: [
            { box: '본문' as const, table: false, cells: [cell('a1i2.2')] },
            { box: '본문' as const, table: false, cells: [cell('a1i2.3')] },
          ],
        },
      },
    };
    const text = (to: string) => [{ item: 'a1i2.2', from: '저장', to }];
    const place = { item: 'a1i2.3', after: 'a1i2.2', look: '진한 버튼' as const };
    const now = editDrawn(drawn, { texts: text('확정'), places: [place] }, '저장을 확정으로');
    expect(now.items.a1i2![1]!.text).toBe('확정');
    expect(now.layout.a1i2!.lines.map((l) => l.cells.map((c) => [c.item, c.look]))).toEqual([
      [
        ['a1i2.2', '보통'],
        ['a1i2.3', '진한 버튼'],
      ],
    ]);
    // 시안 그림이 있으면 고친 항목을 그림 위에 다시 그리게 알린다.
    const picture = {
      width: 1000,
      pieces: [500],
      at: { 'a1i2.2': { box: [10, 10, 60, 20] as [number, number, number, number] } },
      tables: [],
      bars: [],
      menu: [],
      covers: [],
      changed: [],
    };
    const pictured = { ...drawn, layout: { a1i2: { ...drawn.layout.a1i2, picture } } };
    const seen = editDrawn(pictured, { texts: text('확정'), places: [] }, '저장을 확정으로');
    expect(seen.layout.a1i2!.picture!.changed).toEqual(['a1i2.2']);
    const wrong = editDrawn(drawn, { texts: text('완료'), places: [] }, '저장을 확정으로');
    expect(wrong.items).toEqual(items);
  });
  it('선택지는 글에 적힌 것만 더하고, 따로 적은 기간 칸은 하나로 묶는다', () => {
    const spec = check({
      choices: [{ item: 'a1i2.1', values: ['연체', '분실'], ref: 'q1' }],
      conditions: ['a1i1.1', 'a1i1.3'].map((id) => ({
        view: 'a1i1',
        kind: '기간' as const,
        items: [id],
        field: '',
      })),
    });
    expect(spec.choices.map((c) => c.values)).toEqual([['연체']]);
    expect(spec.conditions.map((c) => c.items)).toEqual([['a1i1.1', 'a1i1.3']]);
  });
});
describe('표와 칸이 다루는 대상', () => {
  /** 글만 있는 자료: 화면은 lend이고 항목 번호는 정리글 n2에서 온다. */
  const written = {
    lend: [
      item('n2.1', '입력칸', '물품 이름'),
      item('n2.2', '버튼', '빌리기'),
      item('n2.3', '표의 열', '물품 이름'),
      item('n2.4', '표의 열', '상태'),
    ],
  };
  const lists = [{ view: 'n2', of: '대여', items: ['n2.3', 'n2.4'] }];
  const lend = act({ items: ['n2.2'] });
  it('항목 번호를 화면 번호로 잘못 적으면 그 항목이 있는 화면으로 바로잡는다', () => {
    const found = soundHolds({ lists, forms: [] }, written, [lend]);
    expect(found.lists).toEqual([{ ...lists[0], view: 'lend' }]);
    // 목록과 빈 칸이 함께 있는 화면의 저장은 그 목록에 새로 적는 것이다.
    expect(found.forms).toEqual([{ view: 'lend', of: '대여', mode: '등록' }]);
    const wrong = { view: '없는화면', of: '대여', mode: '조회' as const };
    expect(soundHolds({ lists, forms: [wrong] }, written, []).forms).toEqual([]);
  });
  it('행을 누르면 열리고 그 목록의 항목이 적힌 화면은 답에서 빠져도 그 행을 보는 화면이다', () => {
    const detail = (...names: string[]) => ({
      ...items,
      a1i3: names.map((name, i) => item('a1i3.' + i, '글', name, '값')),
    });
    const opens = act({ items: ['a1i1.1'], do: '화면 열기', to: 'a1i3' });
    const formsOf = (all: Record<string, Item[]>, of: Action) =>
      soundHolds(holds, all, [of]).forms.filter((f) => f.view === 'a1i3');
    expect(formsOf(detail('회원', '대출정보'), opens)).toEqual([
      { view: 'a1i3', of: '대출', mode: '조회' },
    ]);
    // 이름이 하나만 같거나, 행이 아니라 버튼으로 열면 단정하지 않는다.
    expect(formsOf(detail('회원', '연락처'), opens)).toEqual([]);
    expect(formsOf(detail('회원', '대출정보'), { ...opens, items: ['a1i1.3'] })).toEqual([]);
  });
  it('행의 버튼이 보고 있는 화면을 다시 열면 움직이는 것으로 치지 않고 묻는다', () => {
    const inRow = { ...items, a1i1: items.a1i1!.map((x) => ({ ...x, inRow: x.id === 'a1i1.3' })) };
    const open = act({ items: ['a1i1.3'], do: '화면 열기', to: 'a1i1' });
    const made = (all: Record<string, Item[]>, a: Action) =>
      soundSpec({ ...answer, actions: [a] }, all, holds, new Set(Object.keys(items)), source);
    const found = made(inRow, open);
    expect(doing(found, 'a1i1.3').do).toBe('정해야 함');
    expect(found.questions.map((q) => q.question).join()).toContain('그 행에서 무엇이 바뀌나요');
    // 다른 화면을 열거나 행 밖에 있는 버튼이면 그대로 둔다.
    expect(doing(made(inRow, { ...open, to: 'a1i2' }), 'a1i1.3').do).toBe('화면 열기');
    expect(doing(made(items, open), 'a1i1.3').do).toBe('화면 열기');
  });
  it('이미 값이 적힌 칸의 저장은 어느 행의 것인지 짐작하지 않고 묻는다', () => {
    const edited = { lend: written.lend.map((x) => (x.id === 'n2.1' ? { ...x, value: '삽' } : x)) };
    const found = soundHolds({ lists, forms: [] }, edited, [lend]);
    expect(found.forms).toEqual([]);
    const spec = soundSpec(
      { ...answer, actions: [lend] },
      edited,
      found,
      new Set(['lend']),
      source
    );
    expect(doing(spec, 'n2.2').do).toBe('정해야 함');
    expect(spec.questions.some((q) => q.items.includes('n2.2'))).toBe(true);
  });
  it('겹침과 검색 조건의 화면 번호도 바로잡는다', () => {
    const spec = soundSpec(
      {
        ...answer,
        actions: [lend],
        conditions: [{ view: 'n2', kind: '검색어', items: ['n2.1'], field: '물품 이름' }],
        unique: [{ view: 'n2', fields: ['물품 이름'], ref: 'q1', quote: '다시 등록하지 못한다' }],
      },
      written,
      soundHolds({ lists, forms: [] }, written, [lend]),
      new Set(['lend']),
      source
    );
    expect(spec.conditions.map((c) => c.view)).toEqual(['lend']);
    expect(spec.unique.map((u) => u.view)).toEqual(['lend']);
  });
});
describe('저장할 칸이 없는 화면', () => {
  const look = {
    ...items,
    a1i3: [item('a1i3.1', '글', '상태', '연체'), item('a1i3.2', '버튼', '반납 처리')],
  };
  const both = {
    ...holds,
    forms: [...holds.forms, { view: 'a1i3', of: '대출', mode: '조회' as const }],
  };
  const decide = (over: Partial<Action>) =>
    doing(
      soundSpec(
        { ...answer, actions: [act({ items: ['a1i3.2'], to: 'a1i1', ...over })] },
        look,
        both,
        new Set(Object.keys(look)),
        source
      ),
      'a1i3.2'
    );
  it('정해진 값을 저장하면 그 대상의 값을 바꾸는 일이고, 바꿀 값도 없으면 묻는다', () => {
    expect(decide({ sets: [start] })).toMatchObject({ do: '값 바꾸기', to: 'a1i1' });
    expect(decide({}).do).toBe('정해야 함');
  });
});
describe('근거가 확인되지 않은 수정', () => {
  const none = { notes: [], redo: [], texts: [], places: [], unique: [], waiting: [], choices: [] };
  const edit = (over: Partial<Action>) =>
    changeSpec(
      {
        ...none,
        conditions: [],
        enter: false,
        actions: [
          act({ items: ['a1i2.2'], basis: '글', ref: '요청', quote: '없는 글이다', ...over }),
        ],
      },
      check(),
      items,
      holds,
      new Set(['a1i1', 'a1i2']),
      source
    );
  it('움직이던 일을 지우지 않고 그대로 두며, 다르게 바꾸려던 것이면 묻는다', () => {
    const same = edit({ to: 'a1i1' });
    expect(doing(same, 'a1i2.2')).toMatchObject({ do: '저장', to: 'a1i1' });
    expect(same.questions).toEqual(check().questions);
    const other = edit({ do: '삭제' });
    expect(doing(other, 'a1i2.2').do).toBe('저장');
    expect(other.questions.some((q) => q.question.includes('삭제'))).toBe(true);
  });
});
describe('시안에서 읽은 값', () => {
  it('이름이 없거나 겹치는 열의 값도 남긴다', () => {
    const odd = {
      a1i1: [
        item('a1i1.1', '표의 열', '회원', '', ['한서점']),
        item('a1i1.2', '표의 열', '', '', ['새로 옴']),
        item('a1i1.3', '표의 열', '회원', '', ['둘째 칸']),
      ],
    };
    const lists = [{ view: 'a1i1', of: '대출', items: odd.a1i1.map((x) => x.id) }];
    expect(drawnRows(odd, {}, { lists, forms: [] })['대출']![0]).toMatchObject({
      회원: '한서점',
      'a1i1.2': '새로 옴',
      'a1i1.3': '둘째 칸',
    });
  });

  it('글자를 그대로 옮기고, 줄마다 이름이 있는 칸은 이름으로도 찾을 수 있다', () => {
    const rows = drawnRows(items, layout, holds)['대출']!;
    expect(rows.map((r) => [r['회원'], r['번호'], r['상태'], r.at])).toEqual([
      ['한서점', '1', '연체', 'a1i1'],
      ['윤책방', '2', '반납', 'a1i1'],
    ]);
    expect(rows[0]!['대출정보']).toBe('번호 : 1\n상태 : 연체');
  });
  it('흐린 안내 글은 값이 아니다', () => {
    expect(JSON.stringify(drawnRows(items, layout, holds))).not.toContain('이름을 입력');
    expect(JSON.stringify(drawnRows(items, {}, holds))).toContain('이름을 입력');
  });
  it('이름과 값의 수가 다르면 나누지 않는다', () => {
    const { split } = itemText();
    expect(split('대출일/반납일', '2026-01-02 / 2026-01-09')).toEqual({
      대출일: '2026-01-02',
      반납일: '2026-01-09',
    });
    expect(split('대출일/반납일', '2026-01-02')).toEqual({});
    expect(split('메모', '10:30 도착')).toEqual({});
    // 줄이 바뀌어 이어진 값과 날짜도 나눈다.
    expect(split('수정일/등록일', '2026-01-02 /\n2026-01-01')['등록일']).toBe('2026-01-01');
    expect(split('정보', '기간 : 2026-01-02 ~\n2026-01-09\n등급 : 우수')).toEqual({
      기간: '2026-01-02 ~\n2026-01-09',
      등급: '우수',
    });
  });
  it('읽은 항목은 모두 배치에 한 번씩 있다', () => {
    const { items, layout } = placeItems('a1i3', {
      popup: false,
      lines: [
        {
          box: '본문',
          table: false,
          cells: ['저장', '취소'].map((text) => ({
            kind: '버튼' as const,
            text,
            value: '',
            sample: false,
            rows: [],
            x: 1,
            w: 9,
            look: '보통' as const,
            hint: false,
            tall: false,
          })),
        },
      ],
    });
    expect(items.map((x) => x.id + x.text)).toEqual(['a1i3.1저장', 'a1i3.2취소']);
    expect(layout.lines.flatMap((l) => l.cells.map((c) => c.item))).toEqual(['a1i3.1', 'a1i3.2']);
  });
});
