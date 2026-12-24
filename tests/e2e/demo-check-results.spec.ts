import { expect, test } from '@playwright/test';
import { pressEverything } from '../../server/demo-check';
import type { Demo } from '../../src/features/demos/model/demo';

/**
 * 검사 결과를 문제, 확인 못 함, 통과로 나누는 기준. 정상 화면을 문제로 만들면 자동 고치기가 멀쩡한 화면을 바꾸고,
 * 근거가 없는데 통과라고 하면 지어낸 화면을 믿게 된다. 정상과 결함을 같은 화면에서 한 곳만 바꿔 비교한다.
 */
type Read = [kind: string, text: string];
const source =
  '도서를 등록하고 대출 목록을 본다. 회원 번호는 회원 목록에 있어야 한다. 도서명을 입력하세요. 등록된 회원이 아닙니다. 저장하시겠습니까? 예 아니요 상태는 대출중이다.';
const read = (views: Record<string, Read[]>) =>
  Object.fromEntries(
    Object.entries(views).map(([view, all]) => [
      view,
      all.map(([kind, text], i) => ({
        id: `${view}.${i + 1}`,
        kind,
        text,
        value: '',
        sample: false,
      })),
    ])
  ) as Demo['items'];
const demo = (
  scripts: Demo['scripts'],
  views: Record<string, Read[]>,
  over: Partial<Demo> = {}
): Demo => ({
  screens: [{ id: 'loans', unit: 'a1', menu: '대출', title: '목록', from: Object.keys(views) }],
  base: {
    css: '',
    rules: [],
    tables: [
      {
        name: 'loans',
        note: '',
        columns: ['id', 'book', 'state'].map((name) => ({ name, values: '' })),
        rows: [['l1', '책', '대출중']],
      },
      {
        name: 'members',
        note: '',
        columns: ['id', 'no'].map((name) => ({ name, values: '' })),
        rows: [['m1', '회원']],
      },
    ],
  },
  notes: [],
  items: read(views),
  problems: [],
  unsure: [],
  scripts,
  ...over,
});
const run = (d: Demo) => pressEverything(d, new AbortController().signal, source);

const list: Read[] = [
  ['제목', '대출 목록'],
  ['버튼', '도서 등록'],
  ['표의 열', '도서명'],
];
const form: Read[] = [
  ['제목', '도서 등록'],
  ['입력칸', '도서명'],
  ['버튼', '저장'],
];
const add =
  "Demo.db.loans.push({id:Demo.nextId('loans'),book:v(),state:'대출중'});c();Demo.redraw()";
/** 목록과 등록 팝업. save는 저장 버튼이 하는 일, extra는 팝업에 더 있는 칸이다. */
const popup = (save: string, extra = '') => `Demo.screen('loans',(el,ctx)=>{
  el.innerHTML='<h1>대출 목록</h1><button class="open" data-from="v1.2">도서 등록</button><table><tr><th data-from="v1.3">도서명</th></tr>'+Demo.db.loans.map(x=>'<tr><td>'+Demo.esc(x.book)+'</td></tr>').join('')+'</table>';
  el.querySelector('.open').onclick=()=>Demo.go('loans',{view:'v2'});
  if(ctx.view==='v2')Demo.modal('<h2>도서 등록</h2><input aria-label="도서명" data-from="v2.2">${extra}<button class="s" data-from="v2.3">저장</button>',(b,c)=>{const q=x=>b.querySelector(x),v=()=>q('input').value;q('.s').onclick=()=>{${save}}})});`;
const register = (save: string, extra = '', more: Read[] = []) =>
  demo({ a1: popup(save, extra) }, { v1: list, v2: [...form, ...more] });
const one = (html: string, js: string, items: Read[], over: Partial<Demo> = {}) =>
  demo(
    {
      a1: `Demo.screen('loans',el=>{el.innerHTML='${html}';const q=x=>el.querySelector(x);${js}});`,
    },
    { v1: items },
    over
  );

const fine: [string, Demo][] = [
  ['기본 등록', register(add)],
  ['빈 필수값을 막는 저장', register("if(!v()){Demo.toast('도서명을 입력하세요');return}" + add)],
  [
    '필수 선택상자가 있는 저장',
    register(
      "if(!q('select').value){Demo.toast('도서명을 입력하세요');return}" + add,
      '<select aria-label="상태" data-from="v2.4"><option value="">상태</option><option>대출중</option></select>',
      [['선택상자', '상태']]
    ),
  ],
  [
    '저장하기 전에 한 번 더 묻는 저장',
    register(
      "const w=v();Demo.modal('<p>저장하시겠습니까?</p><button class=y>예</button><button class=n>아니요</button>',(x,z)=>{x.querySelector('.y').onclick=()=>{Demo.db.loans.push({id:Demo.nextId('loans'),book:w,state:'대출중'});z();Demo.redraw()};x.querySelector('.n').onclick=z})"
    ),
  ],
  ['값을 바꿔 저장', register(add.replace('book:v()', 'book:v().slice(0,2).toUpperCase()'))],
  [
    '칸 없이 체크만 저장하는 설정',
    one(
      '<h1>대출 설정</h1><label>알림<input type="checkbox" data-from="v1.2"></label><button data-from="v1.3">저장</button>',
      "q('button').onclick=()=>{Demo.db.loans[0].state=q('input').checked?'책':'대출중'}",
      [
        ['제목', '대출 설정'],
        ['체크박스', '알림'],
        ['버튼', '저장'],
      ]
    ),
  ],
  [
    '저장 전의 입력만 바꾸는 추가',
    one(
      '<h1>대출 목록</h1><input aria-label="도서명" data-from="v1.2"><button data-from="v1.3">추가</button><p></p>',
      "q('button').onclick=()=>{q('p').textContent+='책 '}",
      [
        ['제목', '대출 목록'],
        ['입력칸', '도서명'],
        ['버튼', '추가'],
      ]
    ),
  ],
  [
    '있던 값과 같은 값을 저장하는 설정',
    one(
      '<h1>대출 설정</h1><select aria-label="상태" data-from="v1.2"><option>대출중</option></select><button data-from="v1.3">저장</button>',
      "q('button').onclick=()=>{Demo.db.loans[0].state=q('select').value}",
      [
        ['제목', '대출 설정'],
        ['선택상자', '상태'],
        ['버튼', '저장'],
      ]
    ),
  ],
  [
    '조금 뒤에 저장되는 저장',
    register(`const w=v();setTimeout(()=>{${add.replace('v()', 'w')}},300)`),
  ],
  [
    '앞 화면에서 하나뿐인 행을 지운 뒤 여는 상세',
    demo(
      {
        a1: "Demo.screen('loans',el=>{el.innerHTML='<h1>대출 목록</h1>'+Demo.db.loans.map(()=>'<button data-from=\"v1.2\">예</button>').join('');el.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>{Demo.db.loans.splice(i,1);Demo.redraw()})});Demo.screen('detail',el=>{el.innerHTML='<h1>대출 목록</h1>'+(Demo.db.loans[0]?'<button data-from=\"v2.2\">아니요</button>':'');const b=el.querySelector('button');if(b)b.onclick=()=>Demo.go('loans')});",
      },
      {
        v1: [
          ['제목', '대출 목록'],
          ['버튼', '예'],
        ],
        v2: [
          ['제목', '대출 목록'],
          ['버튼', '아니요'],
        ],
      },
      {
        screens: [
          { id: 'loans', unit: 'a1', menu: '대출', title: '목록', from: ['v1'] },
          { id: 'detail', unit: 'a1', menu: '대출', title: '상세', from: ['v2'] },
        ],
      }
    ),
  ],
  [
    '접었다 펴는 조건',
    one(
      '<h1>대출 목록</h1><button data-from="v1.2">상세 조건</button><div><input aria-label="도서명" data-from="v1.3"></div>',
      "q('button').onclick=()=>{q('div').hidden=!q('div').hidden}",
      [
        ['제목', '대출 목록'],
        ['버튼', '상세 조건'],
        ['입력칸', '도서명'],
      ]
    ),
  ],
];
for (const [name, d] of fine)
  test('통과: ' + name, async () => {
    expect(await run(d)).toEqual({ problems: {}, unsure: [] });
  });
test('규칙이 막은 저장은 고장으로 보지 않고, 무엇이라고 막았는지 알린다', async () => {
  const { problems, unsure } = await run(
    register(
      "if(!Demo.db.members.some(m=>m.no===v())){Demo.toast('등록된 회원이 아닙니다');return}" + add
    )
  );
  expect(problems).toEqual({});
  expect(unsure.join()).toContain('등록된 회원이 아닙니다');
});

/** 결함 하나를 심는다. problem은 자동으로 고칠 문제, unsure는 사람이 볼 것이다. */
const broken: [string, Demo, 'problem' | 'unsure', string][] = [
  ['저장을 눌러도 아무 일이 없음', register(''), 'problem', '아무 반응이 없음'],
  ['값을 넣고 저장할 때만 나는 오류', register('if(v())nothing.here=1'), 'problem', 'nothing'],
  ['닫기만 하고 버리는 저장', register('c()'), 'unsure', '저장'],
  ['저장했다고 말하고 버림', register("c();Demo.toast('저장했습니다')"), 'unsure', '저장했습니다'],
  [
    '이름을 늘려 뜻을 더한 버튼',
    { ...register(add), scripts: { a1: popup(add).replace('>저장<', '>저장 관리자 승인<') } },
    'problem',
    '관리자',
  ],
  [
    '숨은 이름만 맞는 버튼',
    {
      ...register(add),
      scripts: {
        a1: popup(add).replace(
          'data-from="v2.3">저장',
          'data-from="v2.3" aria-label="저장">영구 삭제'
        ),
      },
    },
    'problem',
    '영구 삭제',
  ],
  [
    '지어낸 선택지',
    register(
      add,
      '<select aria-label="상태" data-from="v2.4"><option>대출중</option><option>블랙리스트</option></select>',
      [['선택상자', '상태']]
    ),
    'unsure',
    '블랙리스트',
  ],
  [
    '지어낸 입력 안내',
    {
      ...register(add),
      scripts: {
        a1: popup(add).replace(
          'aria-label="도서명"',
          'aria-label="도서명" placeholder="바코드 필수"'
        ),
      },
    },
    'unsure',
    '바코드 필수',
  ],
  [
    '눌러도 아무 일이 없는 버튼',
    one('<h1>대출 목록</h1><button data-from="v1.2">예</button>', '', [
      ['제목', '대출 목록'],
      ['버튼', '예'],
    ]),
    'unsure',
    '아무 변화가 없는 버튼 — 예',
  ],
  [
    '시안이 따로 없는 팝업의 저장이 아무 일도 안 함',
    one(
      '<h1>대출 목록</h1><button data-from="v1.2">도서 등록</button>',
      "q('button').onclick=()=>Demo.modal('<h2>도서 등록</h2><button>저장</button>')",
      [
        ['제목', '대출 목록'],
        ['버튼', '도서 등록'],
      ]
    ),
    'unsure',
    '도서 등록 > 저장',
  ],
  [
    '너무 많아 누르지 못한 버튼',
    one(
      `<h1>대출 목록</h1>${'<button data-from="v1.2">예</button>'.repeat(42)}`,
      "el.querySelectorAll('button').forEach(b=>b.onclick=()=>Demo.toast('예'))",
      [
        ['제목', '대출 목록'],
        ['버튼', '예'],
      ]
    ),
    'unsure',
    '2개는 눌러 보지 못함',
  ],
  ['계산 예가 없는 규칙', register(add, '', []), 'unsure', '연체료 계산'],
  [
    '값이 있는지 보고 읽는 없는 열',
    register('if(v()&&Demo.db.loans[0].fee)return;' + add),
    'unsure',
    'loans.fee',
  ],
  [
    '누르면 나오는 지어낸 팝업',
    register(
      add + ';Demo.modal(\'<h2>도서 등록</h2><input aria-label="카드번호"><button>결제</button>\')'
    ),
    'unsure',
    '카드번호',
  ],
];
broken.find(([name]) => name === '계산 예가 없는 규칙')![1].base.rules = [
  {
    name: 'fee',
    meaning: '연체료 계산',
    refs: [],
    quote: '',
    code: '()=>nothing.here',
    examples: [],
  },
];
for (const [name, d, where, found] of broken)
  test(`드러낸다(${where === 'problem' ? '문제' : '확인 못 함'}): ${name}`, async () => {
    const { problems, unsure } = await run(d);
    expect(where === 'problem' ? JSON.stringify(problems.a1 ?? []) : unsure.join()).toContain(
      found
    );
    if (where === 'unsure') expect(problems).toEqual({});
  });

test('파일이 있어야 하는 등록은 고장으로 단정하지 않는다', async () => {
  const { problems, unsure } = await run(
    register(
      "if(!q('[type=file]').files.length)return;" + add,
      '<input type="file" aria-label="파일" data-from="v2.4">',
      [['입력칸', '파일']]
    )
  );
  expect(problems).toEqual({});
  expect(unsure.join()).toContain('저장');
});

test('맞춰 볼 항목이 없으면 통과가 아니라 확인 못 함이다', async () => {
  const made = '<h1>벌점 관리</h1><input aria-label="벌점"><button>벌점 부과</button>';
  const empty = one(made, '', []);
  const older = one(made, '', [], { items: {} });
  // 옛 버전에 글로 더한 항목만 하나 있어도 시안과 맞춰 본 것이 아니다.
  const partly = one(
    '<h1>대출 목록</h1><button data-from="n1.1">연장</button><input aria-label="벌점">',
    '',
    [],
    {
      items: {},
      notes: [
        {
          id: 'n1',
          refs: [],
          screens: ['loans'],
          topic: '',
          teams: [],
          talk: '',
          status: '합의',
          text: '연장',
          shown: '시연에 있음',
          reason: '',
          adds: [
            {
              kind: '버튼',
              text: '연장',
              places: ['loans'],
              replaces: '',
              uses: [],
              quote: '연장',
            },
          ],
        },
      ],
    }
  );
  const words = one(made, '', [], {
    items: {},
    screens: [{ id: 'loans', unit: 'a1', menu: '대출', title: '목록', from: [] }],
  });
  for (const d of [empty, older, partly, words]) {
    const { problems, unsure } = await run(d);
    expect(problems).toEqual({});
    expect(unsure.join()).toContain('맞춰 보지 못함');
  }
});

/** 목록(a1)에서 상세(b1)로 간다. 문제는 열린 화면이 아니라 틀린 코드를 가진 묶음에 붙어야 한다. */
const two = (inList: string, inDetail = '') =>
  demo(
    {
      a1: `Demo.screen('list',el=>{el.innerHTML='<h1>대출 목록</h1><button data-from="v1.2">상세</button>';el.querySelector('button').onclick=()=>{${inList}}});`,
      b1: `Demo.screen('detail',el=>{el.innerHTML='<h1>대출 상세</h1>';${inDetail}});`,
    },
    {
      v1: [
        ['제목', '대출 목록'],
        ['버튼', '상세'],
      ],
      v2: [['제목', '대출 상세']],
    },
    {
      screens: [
        { id: 'list', unit: 'a1', menu: '대출', title: '목록', from: ['v1'] },
        { id: 'detail', unit: 'b1', menu: '대출', title: '상세', from: ['v2'] },
      ],
    }
  );
for (const [name, d, unit] of [
  ['상세가 없는 열을 읽음', two("Demo.go('detail')", 'Demo.db.loans[0].fee'), 'b1'],
  ['목록이 이동한 뒤 제 코드에서 오류', two("Demo.go('detail');nothing.here=1"), 'a1'],
  ['목록이 이동한 뒤 없는 열에 씀', two("Demo.go('detail');Demo.db.loans[0].fee='1'"), 'a1'],
  ['목록이 없는 화면으로 이동', two("Demo.go('nope')"), 'a1'],
] as const)
  test(`문제를 틀린 코드의 묶음에만 붙인다: ${name}`, async () => {
    expect(Object.keys((await run(d)).problems)).toEqual([unit]);
  });
