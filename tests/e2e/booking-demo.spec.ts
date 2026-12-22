import { copyFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import type { FrameLocator, Page } from '@playwright/test';
import { bookingLayout, bookingPoints } from './booking-demo-data';
import { registerWithAI } from './registration';
import { expect, test } from './studio-test';

// 예매 목록 시연: AI 응답 → 검증 → 저장 → 앱의 시연 → 내려받은 HTML까지 실제 생성 경로로 만들고 직접 조작한다.
// 자료는 모두 가상이다. BOOKING_CAPTURE에 폴더를 주면 눈으로 볼 캡처와 HTML을 남긴다.
const folder = process.env.BOOKING_CAPTURE;
async function capture(page: Page, name: string) {
  if (!folder) return;
  await mkdir(folder, { recursive: true });
  await page.screenshot({ path: folder + '/' + name + '.png' });
}
const noPlan = { state: '', note: '', refs: [] };
const source = [
  '10월 1일(목) - 워크숍 1회차 (주제: 예매)',
  ...bookingPoints.map((p) => '합의 사항: ' + p.text),
].join('\n');

type Ask = (task: string) => unknown;
/** 등록부터 시연 생성까지. */
async function make(page: Page, studio: { ask?: unknown }, demo: Ask = () => bookingLayout()) {
  studio.ask = (task: string) =>
    Promise.resolve(
      task === 'agenda'
        ? { title: '가상 예매 워크숍', summary: '예매 업무', items: [] }
        : task === 'minutes'
          ? {
              title: '가상 예매 워크숍',
              summary: '예매 업무를 한곳에서 처리한다.',
              tasks: '',
              questions: '',
              points: bookingPoints.map(({ text }, i) => ({
                id: '',
                text,
                refs: ['S1:' + (i + 2)],
                status: '합의',
                scope: '반영',
                quote: text,
                conflict: '',
                owner: '',
                plan: noPlan,
              })),
              teams: [],
            }
          : demo(task)
    );
  await page.goto('/meetings/new');
  await page.getByLabel('회의 내용').fill(source);
  await registerWithAI(page);
  await page.getByRole('button', { name: '시연 열기' }).click();
  await expect(page.locator('iframe[title="시연 화면"]')).toBeVisible();
}
const menu = (demo: FrameLocator, name: string) =>
  demo.getByRole('navigation', { name: '업무 메뉴' }).getByRole('button', { name });
const rows = (demo: FrameLocator, name = '예매 목록') =>
  demo.getByRole('table', { name, exact: true }).locator('tbody tr');
const pickers = (demo: FrameLocator) => demo.getByRole('group', { name: '공통 선택' });

/** 앱 안의 시연과 내려받은 파일이 같은지 보려고 같은 조작을 그대로 되풀이한다. */
async function operate(demo: FrameLocator) {
  const search = demo.getByRole('search', { name: '예매 검색' });
  const query = search.getByLabel('검색어');
  const find = search.getByRole('button', { name: '검색', exact: true });
  await expect(rows(demo)).toHaveCount(4);

  // 조건을 고르지 않으면 조회하지 않는다.
  await query.fill('A-1001');
  await find.click();
  await expect(search.getByRole('alert')).toHaveText('검색 조건을 먼저 고르세요.');
  await expect(rows(demo)).toHaveCount(4);
  await search.getByLabel('검색 조건').selectOption('예매번호');
  await find.click();
  await expect(rows(demo)).toHaveCount(1);
  await expect(rows(demo)).toContainText('A-1001');
  await query.fill('2003');
  await query.press('Enter');
  await expect(rows(demo)).toHaveCount(1);
  await expect(rows(demo)).toContainText('B-2003');
  await query.fill('A-1001;B-2003');
  await query.press('Enter');
  await expect(rows(demo)).toHaveCount(2);
  await query.fill('Z-9999');
  await query.press('Enter');
  await expect(rows(demo)).toHaveCount(0);
  await expect(demo.getByText('조건에 맞는 예매가 없습니다.')).toBeVisible();
  await search.getByRole('button', { name: '초기화' }).click();
  await expect(rows(demo)).toHaveCount(4);

  // 고른 공연과 회차는 등록 화면으로 옮겨도 남고 등록란에 먼저 채워진다.
  await pickers(demo).getByLabel('공연').selectOption('별빛 정원');
  await pickers(demo).getByLabel('회차').selectOption('1회차 10/01 19:00');
  await expect(rows(demo)).toHaveCount(2);
  await menu(demo, '예매 등록').click();
  await expect(menu(demo, '예매 등록')).toHaveAttribute('aria-current', 'page');
  await expect(pickers(demo).getByLabel('회차')).toHaveValue('1회차 10/01 19:00');
  const form = demo.getByRole('group', { name: '예매 등록' });
  await expect(form.getByLabel('공연')).toHaveValue('별빛 정원');
  await expect(form.getByLabel('회차')).toHaveValue('1회차 10/01 19:00');

  // 같은 공연·회차의 같은 좌석은 막고, 다른 회차에는 등록한다.
  await form.getByLabel('좌석').fill('1층 A1');
  await form.getByLabel('예매자').fill('한구름');
  await form.getByLabel('상태').selectOption('결제 완료');
  await form.getByRole('button', { name: '등록' }).click();
  await expect(form.getByRole('alert')).toContainText('이 회차에 이미 예매된 좌석입니다.');
  await expect(form.getByLabel('좌석')).toBeFocused();
  await form.getByLabel('회차').selectOption('2회차 10/02 19:00');
  await form.getByRole('button', { name: '등록' }).click();
  await expect(demo.getByRole('heading', { name: '예매 상세' })).toBeVisible();
  await expect(demo.getByRole('definition')).toHaveText([
    'B-2005',
    '별빛 정원',
    '2회차 10/02 19:00',
    '1층 A1',
    '한구름',
    '결제 완료',
    '-',
  ]);
  await demo.getByRole('button', { name: '목록으로' }).click();
  await expect(rows(demo)).toHaveCount(2);
  await expect(rows(demo).last()).toContainText('한구름');
  await expect(rows(demo).last().getByRole('button')).toBeFocused();
  await rows(demo).first().getByRole('button').press('Enter');
  await expect(demo.getByRole('definition').first()).toHaveText('B-2003');

  // 이력은 같은 예매라도 모두 남는다.
  await pickers(demo).getByLabel('회차').selectOption('1회차 10/01 19:00');
  await menu(demo, '재발권 이력').click();
  await expect(rows(demo, '재발권 이력 목록')).toHaveCount(2);
}

async function saved(page: Page, button: string, path: string) {
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: button, exact: true }).click();
  await copyFile(await (await download).path(), path);
  return pathToFileURL(path).href;
}

test('생성한 예매 시연을 앱에서 조작하고 근거·위치·조작 확인을 따로 본다', async ({
  page,
  studio,
}) => {
  await make(page, studio);
  const demo = page.frameLocator('iframe[title="시연 화면"]');
  const summary = page.locator('.coverage');
  await expect(summary).toHaveText(
    '시연 대상 6개 · 원문 연결 6/6 · 화면 위치 5/6 · 조작 확인 5/6 · 미지원 1'
  );
  await capture(page, '1-앱-예매목록');
  const row = (id: string) => page.getByRole('group', { name: new RegExp('^' + id + ' ') });
  await expect(row('R5')).toContainText('미지원');
  await row('R5').getByRole('button', { name: 'R5 자세히' }).click();
  await expect(row('R5')).toContainText('기존 표를 무효로 바꾸는 동작');
  await row('R3').getByRole('button', { name: 'R3 자세히' }).click();
  await expect(page.getByRole('list', { name: 'R3 조작 확인' })).toContainText(
    '다른 공연·회차에는 등록 허용'
  );
  // 조작 확인은 따로 연 시연에서 하므로 보고 있는 시연에는 흔적이 없다.
  await operate(demo);

  // 화면을 옮기면 그 화면의 근거로 바뀐다.
  const panel = page.getByRole('region', { name: '이 화면 근거' });
  await page.getByRole('button', { name: /^이 화면 근거/ }).click();
  await expect(panel).toContainText('재발권 이력');
  await expect(panel).toContainText('S1:5 합의 사항: 재발권 이력은');
  await expect(panel).not.toContainText('R1');
  await menu(demo, '예매 목록').click();
  await expect(panel).toContainText('S1:2 합의 사항: 검색 조건을 고르고');
  await expect(panel.locator('article').filter({ hasText: 'R6' })).toContainText('S1:7');
  await capture(page, '2-앱-이화면근거');
  await panel.press('Escape');
  await expect(panel).toBeHidden();
  await expect(page.getByRole('button', { name: /^이 화면 근거/ })).toBeFocused();

  // 앱이 그린 행에도 의견 위치를 남길 수 있다.
  await page.getByRole('button', { name: '의견 남기기' }).click();
  await rows(demo).last().click();
  await expect(page.getByText(/예매 \d번째 행/).first()).toBeVisible();
});

test('내려받은 시연과 합의 시연본이 인터넷 없이 앱과 똑같이 동작한다', async ({
  page,
  context,
  studio,
}, info) => {
  await make(page, studio);
  await expect(page.locator('.coverage')).toContainText('조작 확인 5/6');
  const at = async (name: string) => {
    if (folder) await mkdir(folder, { recursive: true });
    return folder ? folder + '/' + name : info.outputPath(name);
  };
  const plain = await saved(page, 'HTML 다운로드', await at('예매시연.html'));
  const tracking = await saved(page, '합의 시연본 다운로드', await at('합의시연본.html'));
  await context.setOffline(true);
  const file = await context.newPage();
  const requests: string[] = [];
  file.on('request', (r) => {
    if (!/^(file|data|about|blob):/.test(r.url())) requests.push(r.url());
  });
  const problems: string[] = [];
  file.on('pageerror', (e) => problems.push(e.message));

  await file.goto(plain);
  await capture(file, '3-단독HTML-예매목록');
  await operate(file as unknown as FrameLocator);

  await file.goto(tracking);
  await expect(file.locator('#coverage')).toHaveText(
    '시연 대상 6개 · 원문 연결 6/6 · 화면 위치 5/6 · 조작 확인 5/6 · 미지원 1'
  );
  const demo = file.frameLocator('iframe[title="시연"]');
  await operate(demo);
  const toggle = file.getByRole('button', { name: /^이 화면 근거/ });
  await toggle.click();
  await expect(file.getByRole('complementary', { name: '이 화면 근거' })).toContainText('S1:5');
  await capture(file, '4-합의시연본-근거');
  await file.keyboard.press('Escape');
  await expect(toggle).toBeFocused();
  await file.getByRole('tab', { name: '합의 추적표' }).click();
  await expect(file.locator('#row-R5')).toContainText('미지원');
  await expect(file.locator('#row-R3')).toContainText('조작 확인');
  await capture(file, '5-합의시연본-추적표');
  // 목록 안쪽을 눌러도 그 목록에 연결된 근거를 찾는다.
  await file.getByRole('tab', { name: '시연 화면' }).click();
  await file.getByRole('button', { name: '화면에서 근거 찾기' }).click();
  await rows(demo, '재발권 이력 목록').first().click();
  await expect(file.locator('#row-R4 details').first()).toHaveAttribute('open', '');
  expect(requests).toEqual([]);
  expect(problems).toEqual([]);
  await context.setOffline(false);
});

test('작은 화면과 키보드만으로 조회하고 근거를 닫으면 보던 자리로 돌아온다', async ({
  page,
  studio,
}) => {
  await make(page, studio);
  await page.setViewportSize({ width: 390, height: 844 });
  const demo = page.frameLocator('iframe[title="시연 화면"]');
  await expect(rows(demo)).toHaveCount(4);
  const wide = (root: Page | FrameLocator) =>
    root
      .locator('body')
      .evaluate(
        (b) =>
          b.ownerDocument.documentElement.scrollWidth - b.ownerDocument.documentElement.clientWidth
      );
  expect(await wide(demo)).toBeLessThanOrEqual(0);
  await demo.getByLabel('검색 조건').focus();
  await page.keyboard.press('ArrowDown');
  await demo.getByLabel('검색 조건').selectOption('예매자');
  await page.keyboard.press('Tab');
  await page.keyboard.type('하늘');
  await page.keyboard.press('Enter');
  await expect(rows(demo)).toHaveCount(2);
  const toggle = page.getByRole('button', { name: /^이 화면 근거/ });
  await toggle.scrollIntoViewIfNeeded();
  await capture(page, '6-모바일-목록');
  await toggle.focus();
  await page.keyboard.press('Enter');
  const panel = page.getByRole('region', { name: '이 화면 근거' });
  await expect(panel).toBeInViewport();
  await capture(page, '7-모바일-근거');
  await panel.getByRole('button', { name: '화면에서 보기' }).first().click();
  await expect(panel).toBeHidden();
  await expect(page.getByRole('status', { name: '보는 중인 요구사항' })).toContainText('R1');
  await page.getByRole('button', { name: '원래 화면으로' }).click();
  await toggle.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => scrollY);
  await toggle.click();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(toggle).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(before);
  await expect(rows(demo)).toHaveCount(2);
});

test('규칙을 바꾼 새 버전은 같은 검색어로 달라진 결과를 알리고, 틀린 규칙은 이유와 함께 거절한다', async ({
  page,
  studio,
}) => {
  let step = 0;
  await make(page, studio, () => {
    const next = bookingLayout();
    step++;
    if (step === 1) next.work!.tables[0]!.search!.multiple = false;
    if (step === 2) next.work!.tables[0]!.rows[1]![3] = '1층 A1';
    return next;
  });
  await expect(page.locator('.coverage')).toContainText('조작 확인 5/6');
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await click('수정사항 반영');
  await page.getByLabel('추가 요청 (선택)').fill('예매번호 여러 건을 세미콜론으로 조회');
  await click('AI로 수정사항 반영');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toContainText('이미 중복 규칙에 어긋납니다');
  await click('AI로 수정사항 반영');
  const result = page.getByRole('region', { name: '수정 결과' });
  await expect(result).toContainText('v1 → v2');
  await result.locator('summary').first().click();
  await expect(result).toContainText('‘A-1001;A-1002’ 0건 → 2건');
  await capture(page, '8-버전비교');
});
