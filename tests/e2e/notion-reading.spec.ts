import { expect, test, type Page } from '@playwright/test';
import * as reader from '../../server/read-notion';

// 노션에 접속하지 않는다. 앱이 브라우저에 보내는 읽기 코드를 가상 페이지에서 그대로 실행한다.
const id = '0123456789abcdef0123456789abcdef';
const uuid = '01234567-89ab-cdef-0123-456789abcdef';
const link = 'https://app.notion.com/p/' + id;
type Read = { body: string; links: { name: string }[]; excluded?: string[] };

const block = (key: string, content: string, type = 'text') =>
  `<div data-block-id="${key}" class="notion-${type}-block">${content}</div>`;
const doc = (n: number, name: string) =>
  `<a href="https://app.notion.com/p/${String(n).padStart(32, '0')}">${name}</a>`;

async function read(page: Page, rows: string[], round = 1, child = false): Promise<Read> {
  await page.route('**/*', (route) =>
    route.request().url().startsWith('https://app.notion.com/')
      ? route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: `<div class="layout"><div data-block-id="${uuid}" class="notion-page-block"><h1>가상 문서</h1></div><div class="notion-page-content">${rows.join('')}</div></div>`,
        })
      : route.abort()
  );
  const lines: string[] = [];
  const space = {
    page: () =>
      new Proxy(page, {
        get: (target, key) =>
          key === 'waitForTimeout'
            ? () => target.waitForTimeout(5)
            : (Reflect.get(target, key) as () => unknown).bind(target),
      }),
    finish: async () => {},
  };
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  await new AsyncFunction(
    'createTaskSpace',
    'console',
    reader.notionScript(link, round, '', child)
  )(async () => space, { log: (line: string) => lines.push(line) });
  const data = lines.join('').match(/STUDIO_TEXT_(.+)/)?.[1];
  return JSON.parse(Buffer.from(data!, 'base64').toString('utf8')) as Read;
}

test('본문 문장이 1차 시연으로 시작해도 뒤의 결정과 링크를 버리지 않는다', async ({ page }) => {
  const result = await read(page, [
    block('a', '예약은 최대 4매까지 받기로 합의'),
    block('b', '1차 시연 때 좌석 선택을 보여 주기로 함'),
    block('c', '1차 시연 일정 확정'),
    block('d', '취소 수수료는 10%로 합의 ' + doc(1, '취소 정책 회의록')),
  ]);
  expect(result.body).toContain('취소 수수료는 10%로 합의');
  expect(result.links.map((l) => l.name)).toEqual(['취소 정책 회의록']);
});

for (const [name, title, type] of [
  ['제목 블록', '5. 1차 시연', 'header'],
  ['일반 문단', '1차 시연 회의 (10/22)', 'text'],
  ['부제가 붙은 제목', '5. 1차 시연 - 운영팀', 'sub_header'],
])
  test('시작 폴더의 시연 구획부터 읽지 않는다 · ' + name, async ({ page }) => {
    const result = await read(page, [
      block('a', '1. 회의록 ' + doc(1, '10월 회의록')),
      block('b', title!, type),
      block('c', '시연 뒤 결정 ' + doc(2, '시연 회의록')),
    ]);
    expect(result.body).not.toContain('시연 뒤 결정');
    expect(result.links.map((l) => l.name)).toEqual(['10월 회의록']);
    expect(result.excluded).toEqual([title]);
  });

test('구획 앞의 링크는 구획 뒤에 같은 링크가 또 있어도 한 번만 남긴다', async ({ page }) => {
  const rows = [
    block('a', '1. 회의록 ' + doc(1, '정책 회의록')),
    block('b', '참고 ' + doc(1, '정책 회의록')),
    block('c', '5. 1차 시연', 'header'),
    block('d', '다시 보기 ' + doc(1, '정책 회의록') + doc(2, '시연 회의록')),
  ];
  expect((await read(page, rows)).links.map((l) => l.name)).toEqual(['정책 회의록']);
  expect((await read(page, rows, 2)).links.map((l) => l.name)).toEqual([
    '정책 회의록',
    '시연 회의록',
  ]);
});

test('다음 차수에서는 직전 시연 구획까지 읽고 시연 HTML은 가져오지 않는다', async ({ page }) => {
  const rows = [
    block('a', '1. 회의록'),
    block('b', '5. 1차 시연', 'header'),
    block('c', '시연 뒤 결정 ' + doc(2, '시연 회의록') + doc(3, '1차 시연본.html')),
    block('d', '6. 2차 시연', 'header'),
    block('e', '아직 읽지 않을 내용'),
  ];
  const result = await read(page, rows, 2);
  expect(result.body).toContain('시연 뒤 결정');
  expect(result.body).not.toContain('아직 읽지 않을 내용');
  expect(result.links.map((l) => l.name)).toEqual(['시연 회의록']);
});

test('단 나누기와 토글 안의 시연 구획도 순서대로 자르고 앞의 링크는 남긴다', async ({ page }) => {
  const inside =
    block('a', '1. 회의록 ' + doc(1, '10월 회의록')) +
    block('b', '5. 1차 시연') +
    block('c', '시연 뒤 결정 ' + doc(2, '시연 회의록'));
  for (const rows of [
    [block('list', block('col', inside, 'column'), 'column_list')],
    [block('toggle', '개발 진행' + inside, 'toggle')],
  ]) {
    const result = await read(page, rows);
    expect(result.body).toContain('1. 회의록');
    expect(result.body).not.toContain('시연 뒤 결정');
    expect(result.links.map((l) => l.name)).toEqual(['10월 회의록']);
  }
});

test('나중에 펼쳐진 토글의 내용도 문서 순서를 지킨다', async ({ page }) => {
  const toggle = `<div data-block-id="t" class="notion-toggle-block"><div role="button" aria-expanded="false" aria-label="열기" onclick="this.setAttribute('aria-expanded','true');setTimeout(()=>this.parentElement.insertAdjacentHTML('beforeend','<div data-block-id=&quot;in&quot; class=&quot;notion-text-block&quot;>토글 속 결정</div>'),20)">회의 정리</div></div>`;
  const result = await read(page, [toggle, block('z', '마지막 줄')]);
  expect(result.body.split('\n').filter(Boolean)).toEqual([
    '가상 문서',
    '회의 정리',
    '토글 속 결정',
    '마지막 줄',
  ]);
});

test('하위 회의록은 시연 제목이 있어도 본문을 끝까지 읽는다', async ({ page }) => {
  const rows = [block('a', '1차 시연'), block('b', '시연에서 확인할 좌석 결정')];
  const result = await read(page, rows, 1, true);
  expect(result.body).toContain('시연에서 확인할 좌석 결정');
});
