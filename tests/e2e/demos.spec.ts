import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test as base, type Page } from '@playwright/test';
import type { z } from 'zod';
import { demoSandbox } from '../../src/features/demos/model/demo-address';
import { createDemos, readDemoAddress, runDemoCommand, type Demos } from '../../server/demos';

/** 개발 서버 대신 이 과정에서 실제 저장·작업·버튼 검사를 돌리고, AI 답만 가짜로 준다. Codex를 부르지 않는다. */
type Answers = {
  fail?: string;
  pictures: number[];
  prompts: string[];
  hold?: Promise<void>;
  /** 이 말로 시작하는 물음만 붙잡아 둔다. */
  holdAt?: string;
};
const note = (refs: string[], text: string, status = '합의') => ({
  refs,
  screens: ['list'],
  status,
  text,
  topic: '예약 찾기',
  teams: [],
  talk: '전화번호로 찾자는 의견도 있었다',
  adds: [],
  shown: '시연에 있음',
  reason: '',
});
const cell = (kind: string, text: string, value = '', rows: string[] = []) => ({
  kind,
  text,
  value,
  rows,
  sample: false,
  x: 2,
  w: 30,
  look: '보통',
  hint: false,
  tall: false,
});
/** 시안 한 장: 금액, 예약자 칸, 등록·다운로드 버튼, 예약 목록. */
const drawn = [
  cell('제목', '예약 목록'),
  cell('글', '금액', '1000원'),
  cell('입력칸', '예약자 *'),
  cell('버튼', '예약 등록'),
  cell('버튼', '다운로드'),
  cell('표의 열', '예약자', '한서점', ['한서점']),
];
const act = (item: string, over: object) => ({
  items: [item],
  do: '저장',
  to: '',
  sets: [],
  basis: '이름',
  ref: '',
  quote: '',
  question: '',
  ...over,
});
const nothing = {
  actions: [],
  conditions: [],
  unique: [],
  waiting: [],
  choices: [],
  enter: false,
  notes: [],
};
const none = { summary: '금액을 바꿨습니다.', question: '', notes: [], screens: [], tasks: [] };
function reply(prompt: string): unknown {
  if (prompt.startsWith('첨부한 시안'))
    return {
      popup: false,
      lines: drawn.map((c) => ({ box: '본문', table: c.kind === '표의 열', cells: [c] })),
    };
  if (prompt.startsWith('자료를 시연의'))
    return {
      screens: [{ id: 'list', unit: 'a1', menu: '예약', title: '예약 목록', from: ['a1i1'] }],
    };
  if (prompt.startsWith('시안의 표와 칸이'))
    return {
      lists: [{ view: 'a1i1', of: '예약', items: ['a1i1.6'] }],
      forms: [{ view: 'a1i1', of: '예약', mode: '등록' }],
    };
  if (prompt.startsWith('정리글과 원문이'))
    return {
      ...nothing,
      notes: [{ note: 'n1', items: ['a1i1.3'], state: '설계서에 있음', question: '' }],
    };
  if (prompt.startsWith('시안 a1i1의 항목이'))
    return {
      actions: [
        act('a1i1.4', {}),
        act('a1i1.5', { do: '정해야 함', basis: '없음', question: '무엇을 내려받나요?' }),
      ],
      conditions: [],
    };
  const price = prompt.match(/(\d+)원으로/)?.[1];
  if (prompt.startsWith('화면 설계서에서'))
    return {
      ...nothing,
      redo: [],
      places: [],
      texts: [{ item: 'a1i1.2', from: '1000원', to: price + '원' }],
    };
  if (prompt.startsWith('아래 번호의'))
    return { notes: [note(prompt.match(/번호: (.+)/)![1]!.split(', '), '이름으로 예약을 찾는다')] };
  if (prompt.startsWith('개발자의 수정'))
    return price
      ? { ...none, tasks: [{ unit: 'a1', what: '금액 바꾸기', notes: [], refs: [] }] }
      : { ...none, question: '얼마로 바꿀까요?' };
  if (prompt.includes('차 자료를 지금 시연에'))
    return {
      ...none,
      summary: '2차 자료',
      notes: [
        {
          ...note(
            ['bp1'].filter((r) => prompt.includes(`[${r}]`)),
            '전화번호로 예약을 찾는다'
          ),
          replaces: 'n1',
          relation: '바꿈',
        },
      ],
    };
  throw Error('준비하지 않은 물음 ' + prompt.slice(0, 60));
}
const test = base.extend<{ ai: Answers; server: { demos: Demos } }>({
  ai: async ({ baseURL: _ }, provide) => provide({ pictures: [], prompts: [] }),
  server: [
    async ({ context, ai }, use) => {
      const folder = await mkdtemp(join(tmpdir(), 'demos-e2e-'));
      const open = () =>
        createDemos({
          folder,
          ask: async (schema, prompt, pictures) => {
            ai.prompts.push(prompt);
            ai.pictures.push(pictures.length);
            if (!ai.holdAt || prompt.startsWith(ai.holdAt)) await ai.hold;
            if (ai.fail && prompt.startsWith(ai.fail)) throw Error('quota');
            return schema.parse(reply(prompt)) as z.infer<typeof schema>;
          },
        });
      const server = { demos: open() };
      await context.route('**/__studio/demos**', async (route) => {
        const request = route.request();
        try {
          if (request.method() === 'GET') {
            const { id, number, pictures } = readDemoAddress(
              request.url().split('/__studio/demos')[1]!
            );
            await route.fulfill({
              contentType: 'text/html; charset=utf-8',
              headers: { 'Content-Security-Policy': demoSandbox },
              body: await server.demos.html(id, number, pictures),
            });
          } else
            await route.fulfill({
              json: await runDemoCommand(server.demos, request.postData() ?? ''),
            });
        } catch (e) {
          await route.fulfill({ status: 409, json: { message: (e as Error).message } });
        }
      });
      await use(server);
      await server.demos.close();
      await rm(folder, { recursive: true, force: true });
    },
    { auto: true },
  ],
});
/** 가로 400, 세로 1200인 실제 PNG. */
const drawing = (page: Page) =>
  page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 400;
    c.height = 1200;
    c.getContext('2d')!.fillRect(0, 0, 200, 600);
    return c.toDataURL('image/png');
  });
const stamp = { author: '가상', createdAt: '', editedAt: null };
const planFile = (src: string) => ({
  docTitle: '예약 기획안',
  figmaToken: 'secret-token',
  specs: [
    {
      id: 's',
      code: 'A',
      group: '예약',
      title: '예약 목록',
      status: 'DRAFT',
      currentVersionLabel: 'v1',
      figmaUrl: '',
      policySummary: '',
      updatedAt: '',
      comments: [],
      versions: [],
      statusLogs: [{}],
      images: [
        {
          id: 'i',
          name: '목록.png',
          src,
          figmaUrl: '',
          descriptions: [
            {
              id: 'd',
              num: 1,
              title: '1',
              content: '목록 설명',
              versionLabel: 'v1',
              labelPos: null,
              ...stamp,
            },
          ],
          questions: [
            {
              id: 'q',
              role: '운영',
              pinX: 10,
              pinY: 20,
              area: null,
              title: '검색',
              content: '무엇으로 찾나요?',
              imageUrl: '',
              status: 'RESOLVED',
              ...stamp,
              answers: [
                {
                  id: 'a',
                  content: '이름으로 찾습니다',
                  imageUrl: src,
                  isAccepted: true,
                  ...stamp,
                },
              ],
            },
          ],
        },
      ],
    },
  ],
});
const attach = (page: Page, name: string, data: unknown) =>
  page.getByLabel('파일').setInputFiles({
    name,
    mimeType: 'application/json',
    buffer: Buffer.from(typeof data === 'string' ? data : JSON.stringify(data)),
  });
const start = async (page: Page) => {
  await page.goto('/demos');
  await attach(page, '기획안.json', planFile(await drawing(page)));
  await expect(page.getByText('화면 1 · 그림 2 · 설명 1 · 질문 1 · 답변 1')).toBeVisible();
  await page.getByRole('button', { name: '시연 만들기' }).click();
};
const stage = (page: Page) => page.frameLocator('iframe[title$="시연"]').frameLocator('#demo');

/** 새 버전은 앱이 브라우저를 따로 띄워 버튼을 모두 눌러 본 뒤에 나온다. */
const made = { timeout: 30_000 };
test('기획안을 넣으면 넓은 시연과 정리본이 나오고, 고친 내용이 새 버전으로 남고, 내려받아 열린다', async ({
  page,
  ai,
}) => {
  await start(page);
  await expect(page.getByRole('button', { name: '1차 시연 v1' })).toBeVisible(made);
  await expect(page.getByText('시안 1/1 · 질문·설명 2/2 · 찾은 문제 없음')).toBeVisible();
  // 400×1200 시안은 전체 한 장과 크게 본 두 장으로 읽는다.
  expect(Math.max(...ai.pictures)).toBe(3);
  expect(ai.prompts.join()).not.toContain('secret-token');
  const shell = page.frameLocator('iframe[title$="시연"]');
  await expect(stage(page).getByText('1000원')).toBeVisible();
  await stage(page).getByRole('textbox', { name: '예약자' }).fill('윤책방');
  await stage(page).getByRole('button', { name: '예약 등록' }).click();
  await expect(stage(page).getByRole('cell')).toHaveText(['한서점', '윤책방']);
  await expect(shell.getByText('이름으로 예약을 찾는다')).toBeVisible();
  await expect(shell.getByAltText('원래 시안')).toBeVisible();
  await stage(page).getByRole('button', { name: '다운로드' }).click();
  await expect(stage(page).getByText('자료에 동작이 없습니다: 다운로드')).toBeVisible();
  // 회의자료처럼 종합한 정리도 따로 본다.
  await shell.getByRole('button', { name: '전체 정리' }).click();
  const whole = shell.getByRole('article', { name: '전체 정리' });
  await expect(whole.getByText('합의 1건')).toBeVisible();
  await expect(whole.getByRole('heading', { name: '주 내용' })).toBeVisible();
  await expect(whole.getByText('예약 찾기: 이름으로 예약을 찾는다')).toBeVisible();
  await expect(whole.getByRole('heading', { name: /팀별 안건/ })).toBeVisible();
  await expect(whole.getByText('오간 이야기: 전화번호로 찾자는 의견도 있었다')).toBeVisible();
  // 근거가 된 원문은 앱에서만 펼쳐 본다.
  await whole.getByRole('button', { name: '원문 보기' }).first().click();
  const original = page.getByRole('region', { name: '원문' });
  await expect(original).toContainText('이름으로 찾습니다');
  await original.getByRole('button', { name: '원문 닫기' }).click();
  await expect(original).toBeHidden();
  await expect(whole.getByText('정해야 할 것 1건')).toBeVisible();
  // 무엇을 누르면 무엇이 되는지와 근거를 화면마다 표로 보인다.
  await expect(whole.getByRole('heading', { name: '시연 계획 · 화면 1개' })).toBeVisible();
  await expect(whole.getByRole('row', { name: /다운로드.*정해야 함/ })).toBeVisible();
  await shell.getByRole('button', { name: '예약 목록' }).click();
  await expect(whole).toBeHidden();
  // 시연은 브라우저의 너비를 모두 쓴다.
  const box = await page.locator('iframe').boundingBox();
  expect(box!.width).toBe(page.viewportSize()!.width);

  await page.getByRole('button', { name: '수정 요청' }).click();
  await page.getByLabel('고칠 내용').fill('금액을 2500원으로 바꿔 주세요');
  await page.getByRole('button', { name: '시연에 반영' }).click();
  await expect(page.getByRole('button', { name: '1차 시연 v2' })).toBeVisible(made);
  expect(ai.prompts.find((x) => x.startsWith('개발자의 수정'))).toContain('list 예약 목록');
  await expect(stage(page).getByText('2500원')).toBeVisible();
  const saving = page.waitForEvent('download');
  await page.getByRole('button', { name: '내려받기' }).click();
  const file = await saving;
  const html = await readFile(await file.path(), 'utf8');
  expect(file.suggestedFilename()).toBe('예약 기획안 1차 시연 v2.html');
  await page.getByRole('button', { name: '1차 시연 v1' }).click();
  await expect(stage(page).getByText('1000원')).toBeVisible();
  await expect(page.getByRole('button', { name: '수정 요청' })).toBeDisabled();
  expect(html).not.toContain('이름으로 찾습니다');
  await page.setContent(html);
  await expect(page.getByRole('button', { name: '원문 보기' })).toHaveCount(0);
  await expect(page.frameLocator('#demo').getByText('2500원')).toBeVisible();
  await expect(page.getByAltText('원래 시안')).toBeVisible();
});
test('요청이 모호하면 묻고, 요청 글을 고쳐 다시 보낼 수 있다', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: '수정 요청' }).click();
  await page.getByLabel('고칠 내용').fill('금액을 바꿔 주세요');
  await page.getByRole('button', { name: '시연에 반영' }).click();
  await expect(page.getByRole('alert')).toContainText('얼마로 바꿀까요?');
  await page.getByRole('button', { name: '요청 고쳐 다시 보내기' }).click();
  await expect(page.getByLabel('고칠 내용')).toHaveValue('금액을 바꿔 주세요');
  await page.getByLabel('고칠 내용').fill('금액을 300원으로 바꿔 주세요');
  await page.getByRole('button', { name: '시연에 반영' }).click();
  await expect(stage(page).getByText('300원')).toBeVisible();
});
test('되물음에 바로 답하면 이어서 반영한다', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: '수정 요청' }).click();
  await page.getByLabel('고칠 내용').fill('금액을 바꿔 주세요');
  await page.getByRole('button', { name: '시연에 반영' }).click();
  await expect(page.getByRole('alert')).toContainText('얼마로 바꿀까요?');
  await page.getByLabel('물음에 답하기').fill('금액을 300원으로');
  await page.getByRole('button', { name: '답하고 이어서 하기' }).click();
  await expect(stage(page).getByText('300원')).toBeVisible();
});
test('정해야 할 것을 세어 알리고, 적은 답이 물음과 함께 수정 요청으로 반영된다', async ({
  page,
  ai,
}) => {
  await start(page);
  await page.getByRole('button', { name: '확인할 것 1' }).click();
  await page.getByText('정해야 할 것 1가지').click();
  const send = page.getByRole('button', { name: '적은 답을 시연에 반영' });
  await expect(send).toBeDisabled();
  await page.getByLabel('답', { exact: false }).fill('금액을 300원으로 적은 표');
  await send.click();
  await expect(page.getByRole('button', { name: '1차 시연 v2' })).toBeVisible(made);
  await expect(stage(page).getByText('300원')).toBeVisible();
  const asked = ai.prompts.findLast((x) => x.startsWith('개발자의 수정'));
  expect(asked).toContain('[예약 목록] 무엇을 내려받나요? 답: 금액을 300원으로 적은 표');
});
test('필수 칸이 비어 저장하지 못하면 앱이 비어 있는 칸의 이름을 알린다', async ({ page }) => {
  await start(page);
  // 만드는 동안 열린 정리본이 완성된 시연으로 바뀐 뒤에 본다.
  await expect(page.getByRole('button', { name: '1차 시연 v1' })).toBeVisible(made);
  await expect(stage(page).getByText('1000원')).toBeVisible();
  await stage(page)
    .locator('body')
    .evaluate(() => {
      (window as unknown as { Demo: { missing(names: string[]): void } }).Demo.missing([
        '회원 이름 *',
        '대출일 *',
      ]);
    });
  await expect(
    stage(page).getByText('비어 있어 저장하지 않았습니다: 회원 이름, 대출일')
  ).toBeVisible();
});
test('다음 회차 자료는 기존 합의를 바꾸지 않고, 다른 내용을 보여 고르게 한다', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: '다음 회차 자료' }).click();
  await page.getByLabel('회의 요약').fill('전화번호로 예약을 찾기로 했다');
  await page.getByRole('button', { name: '2차 시연 만들기' }).click();
  await expect(page.getByRole('button', { name: '2차 시연 v2' })).toBeVisible(made);
  await page.getByRole('button', { name: /확인할 것/ }).click();
  await expect(page.getByText('기존: 이름으로 예약을 찾는다')).toBeVisible();
  await expect(page.getByText('새 자료: 전화번호로 예약을 찾는다')).toBeVisible();
  await page.getByRole('button', { name: '기존 유지' }).click();
  await expect(page.getByText('기존: 이름으로 예약을 찾는다')).toBeHidden();
});
test('양식이 다른 JSON과 읽지 못한 링크는 이유를 알리고, 빠진 채로 만들지 않는다', async ({
  page,
  ai,
}) => {
  await page.route('**/__studio/notion', (r) => r.fulfill({ status: 503, json: {} }));
  await page.goto('/demos');
  await attach(page, '다른양식.json', { rows: [] });
  await expect(page.getByRole('alert')).toContainText('지원하지 않는 JSON 양식');
  await expect(page.getByRole('button', { name: '시연 만들기' })).toBeDisabled();
  await page.getByLabel('노션·피그마 링크').fill('https://www.notion.so/page-1');
  await page.getByRole('button', { name: '링크 읽기' }).click();
  await expect(page.getByText('읽지 못한 링크가 1개')).toBeVisible();
  await page.getByLabel('파일').setInputFiles({
    name: '사전.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('가'.repeat(100001)),
  });
  await expect(page.getByText('사전.txt: 글이 매우 길어')).toBeVisible();
  await page.getByRole('button', { name: '사전.txt 빼기' }).click();
  await page.getByLabel('회의 요약').fill('환불은 7일 안에 한다');
  await expect(page.getByRole('button', { name: '시연 만들기' })).toBeDisabled();
  await page.getByRole('button', { name: /빼기/ }).click();
  await expect(page.getByRole('button', { name: '시연 만들기' })).toBeEnabled();
  expect(ai.prompts).toEqual([]);
});
test('정리가 끝나면 시연을 기다리지 않고 정리본부터 열린다', async ({ page, ai }) => {
  let release = () => {};
  ai.hold = new Promise<void>((done) => (release = done));
  ai.holdAt = '정리글과 원문이';
  await start(page);
  const shell = page.frameLocator('iframe[title$="시연"]');
  const whole = shell.getByRole('article', { name: '전체 정리' });
  await expect(whole.getByText('예약 찾기: 이름으로 예약을 찾는다')).toBeVisible();
  await expect(whole.getByText('시연은 아직 만드는 중입니다')).toBeVisible();
  await expect(whole.getByText('합의했지만 시연에 없는 것')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '내려받기' })).toHaveCount(0);
  release();
  await expect(page.getByRole('button', { name: '1차 시연 v1' })).toBeVisible(made);
  await expect(stage(page).getByText('1000원')).toBeVisible();
});
test('만들다 멈추면 이유를 보이고, 새로고침한 뒤에도 이어서 끝낸다', async ({ page, ai }) => {
  ai.fail = '정리글과 원문이';
  await start(page);
  await expect(page.getByRole('alert')).toContainText('사용 한도');
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('사용 한도');
  ai.fail = undefined;
  ai.prompts.length = 0;
  await page.getByRole('button', { name: '이어서 하기' }).click();
  await expect(stage(page).getByText('1000원')).toBeVisible();
  expect(ai.prompts).toHaveLength(1);
});
