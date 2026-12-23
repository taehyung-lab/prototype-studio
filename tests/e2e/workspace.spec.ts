import { readFile } from 'node:fs/promises';
import { test, expect, type Page } from './studio-test';
import { registerWithAI } from './registration';
test('HTML 자료에서는 화면 본문만 읽고 노션 원문은 검토 후 정리에 사용한다', async ({ page }) => {
  await page.addInitScript(() => {
    const original = window.fetch;
    window.fetch = async (url, init) => {
      if (url === '/__studio/notion')
        return Response.json({ body: '기획팀은 좌석별 확인을 요청했다.' });
      if (url === '/__studio/ai') {
        sessionStorage.setItem('minutes-body', String(init?.body));
        return Response.json({ code: 'provider' }, { status: 502 });
      }
      return original(url, init);
    };
  });
  await page.goto('/meetings/new');
  await page.locator('[type=file]').setInputFiles({
    name: 'test.html',
    mimeType: 'text/html',
    buffer: Buffer.from(
      '<style>secret-style</style><h1>신청 순서</h1><script>alert("bad")</script><p>신청서 확인</p>'
    ),
  });
  await expect(page.getByText('test.html', { exact: true })).toBeVisible();
  await page
    .getByLabel('자료 링크')
    .fill('https://app.notion.com/p/test-00000000000000000000000000000001');
  await page.getByRole('button', { name: '링크 추가' }).click();
  await expect(page.getByText('노션 본문을 가져왔습니다.')).toBeVisible();
  // AI에 보내기 전에 가져온 본문을 볼 수 있다.
  await page.getByText('본문 보기·고치기').last().click();
  await expect(page.getByLabel('Notion 본문 본문', { exact: true })).toHaveValue(/좌석별/);
  await page.getByRole('button', { name: 'AI로 정리하기' }).click();
  await expect(page.getByText(/결과를 받지 못했습니다/)).toBeVisible();
  const sent = await page.evaluate(() => sessionStorage.getItem('minutes-body'));
  expect(sent).toContain('기획팀은 좌석별 확인을 요청했다.');
  expect(sent).not.toContain('app.notion.com');
  await page.getByRole('button', { name: 'AI 없이 등록' }).click();
  await expect(page.getByText('내용 수정')).toBeVisible();
  const panel = page.getByRole('complementary', { name: '원본 및 참고 자료' });
  await expect(panel.getByText('등록한 본문 2건')).toBeVisible();
  await expect(panel.getByText('Notion 본문')).toBeVisible();
  await expect(panel.getByRole('link', { name: /노션 원문 열기/ })).toHaveAttribute(
    'href',
    /00001$/
  );
  await expect(panel.getByText(/링크만 저장/)).toHaveCount(0);
  await page.getByText('test.html', { exact: true }).click();
  await expect(page.locator('.original').filter({ hasText: '신청서 확인' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('secret-style');
  await expect(page.locator('body')).not.toContainText('alert(');
});
test('자유 구성 화면의 표, 조건 분기 및 입력값 반영', async ({ page }) => {
  await page.addInitScript(() => {
    const original = window.fetch;
    window.fetch = async (url, init) =>
      url === '/__studio/ai'
        ? Response.json({
            summary: '좌석별 검표',
            html: '<section data-screen="start"><table><tr><td>가상 공연</td></tr></table><input id="name"><input id="agree" type="checkbox"><button id="next" data-go="ok" data-if="agree" data-else="no">검표</button></section><section data-screen="no"><button data-go="start">재시도</button></section><section data-screen="ok"><output data-bind="name"></output></section>',
            css: 'table {width:100%}',
          })
        : original(url, init);
  });
  await page.goto('/meetings/refund/studio');
  await page.getByText('수정사항 반영').click();
  await page.getByRole('checkbox', { name: /자유 레이아웃/ }).check();
  await page.getByText('AI로 수정사항 반영').click();
  const f = page.frameLocator('iframe');
  await expect(f.locator('table')).toContainText('가상 공연');
  await f.locator('#name').fill('가상 관객');
  await f.getByText('검표').click();
  await f.getByText('재시도').click();
  await f.locator('#agree').check();
  await f.getByText('검표').click();
  await expect(f.locator('output')).toHaveText('가상 관객');
  await page.reload();
  await expect(f.locator('table')).toContainText('가상 공연');
});
test('외부 사이트의 저장 및 노션 조회 거부', async ({ request }) => {
  for (const key of ['meetings', 'notion']) {
    const res = await request.post('/__studio/' + key, {
      headers: { origin: 'https://example.org' },
      data: {},
    });
    expect(res.status()).toBe(403);
  }
});

async function openDetailsPreview(page: Page) {
  await page.addInitScript(() => {
    const original = window.fetch;
    window.fetch = async (url, init) =>
      url === '/__studio/ai'
        ? Response.json({
            summary: '신청 상세',
            html: '<section data-screen="start"><input type="email" id="email"><div data-point="R1" id="group">신청자 <output data-bind="email"></output></div><button data-set="mode=edit">상세 보기</button><div data-show="mode=edit"><input id="name" required></div><button data-go="end">저장</button></section><section data-screen="end"><p>저장 완료</p></section>',
            css: '#group{padding:20px}',
          })
        : original(url, init);
  });
  await page.goto('/meetings/refund/studio');
  await page.getByText('수정사항 반영').click();
  await page.getByRole('checkbox', { name: /자유 레이아웃/ }).check();
  await page.getByText('AI로 수정사항 반영').click();
  return page.frameLocator('iframe');
}
test('상위 영역에 의견을 남겨도 하위 출력값이 요청에 포함되지 않는다', async ({ page }) => {
  const f = await openDetailsPreview(page);
  await f.locator('#email').fill('private@example.test');
  await expect(f.locator('output')).toHaveText('private@example.test');
  await page.getByText('의견 남기기').click();
  await f.locator('#group').click({ position: { x: 5, y: 5 } });
  await page.getByLabel('의견 입력').fill('여백 넓히기');
  await page.getByText('의견 등록').click();
  await expect(page.locator('.thread').getByText('여백 넓히기')).toBeVisible();
  await page.getByText('수정사항 반영').click();
  await page.getByText('기타 옵션').click();
  const saved = page.waitForEvent('download');
  await page.getByText('AI 요청 다운로드').click();
  const body = await readFile(await (await saved).path(), 'utf8');
  const feedback = JSON.parse(body).feedback[0];
  expect(feedback.elements[0].id).toBe('group');
  expect(feedback.capture.png).toMatch(/^data:image\/png;base64,/);
  expect(body.includes('private@example.test')).toBe(false);
});
test('숨겨진 필수 항목은 상세 보기를 막지 않고 열린 뒤 저장 시 검사한다', async ({ page }) => {
  const f = await openDetailsPreview(page);
  await f.getByText('상세 보기').click();
  await expect(f.locator('#name')).toBeVisible();
  await f.getByText('저장', { exact: true }).click();
  await expect(f.locator('#name')).toBeVisible();
  await f.locator('#name').fill('가상 신청인');
  await f.getByText('저장', { exact: true }).click();
  await expect(f.getByText('저장 완료')).toBeVisible();
});

test('홈과 회의 등록은 자료로 시연 만들기로 가고, 이전 회의도 계속 열린다', async ({ page }) => {
  for (const path of ['/meetings/new', '/meetings/refund/studio', '/meetings/refund']) {
    await page.goto(path);
    await page.getByRole('link', { name: /홈/ }).first().click({ timeout: 3000 });
    await expect(page).toHaveURL(/\/demos$/);
    await expect(page.getByRole('heading', { name: '자료로 시연 만들기' })).toBeVisible();
  }
  await page.getByRole('link', { name: '이전 회의' }).click();
  await expect(page.getByRole('heading', { name: '회의 목록' })).toBeVisible();
  await page.getByRole('button', { name: '회의 등록' }).click();
  await expect(page).toHaveURL(/\/demos$/);
});

test('노션 본문을 편집한 뒤에도 원문 링크를 유지하고 정리에는 편집본만 보낸다', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = window.fetch;
    window.fetch = async (url, init) => {
      if (url === '/__studio/notion')
        return Response.json({ body: '좌석별 상태 표시\n삭제할 메모' });
      if (url === '/__studio/ai') {
        // 새 등록 흐름의 빠른 초안과 등록 직후 자동 시연은 quick-registration.spec.ts가 검사한다.
        const { task } = JSON.parse(String(init?.body));
        if (task === 'agenda') return Response.json({ title: '발권 회의', summary: '', items: [] });
        if (task !== 'minutes') return new Response(null, { status: 502 });
        sessionStorage.setItem('sent', String(init?.body));
        return Response.json({
          title: '발권 회의',
          summary: '발권 상태',
          points: [
            {
              id: '',
              text: '상태 표시',
              refs: ['S1:1'],
              status: '합의',
              owner: '',
              plan: { state: '', note: '', refs: [] },
            },
          ],
          teams: [],
          tasks: '개발팀 확인',
          questions: '없음',
        });
      }
      return original(url, init);
    };
  });
  await page.goto('/meetings/new');
  const url = 'https://app.notion.com/p/test-00000000000000000000000000000001';
  await page.getByLabel('자료 링크').fill(url);
  await page.getByRole('button', { name: '링크 추가' }).click();
  await page.getByText('본문 보기·고치기').click();
  const reference = page.getByLabel('Notion 본문 본문', { exact: true });
  await expect(reference).toHaveValue(/삭제할 메모/);
  await reference.fill('좌석별 상태 표시');
  await page.reload();
  await registerWithAI(page);
  const panel = page.getByRole('complementary', { name: '원본 및 참고 자료' });
  await expect(panel.getByText('AI 정리에 사용한 본문 1건')).toBeVisible();
  await expect(panel.getByText('Notion 본문 · 편집본')).toBeVisible();
  await expect(panel.getByText(/링크만 저장/)).toHaveCount(0);
  await expect(panel.getByRole('link', { name: '노션 원문 열기' })).toHaveAttribute('href', url);
  await panel.getByText('본문 전체 보기').click();
  await expect(panel.locator('.original')).toHaveText('좌석별 상태 표시');
  const sent = await page.evaluate(() => sessionStorage.getItem('sent'));
  expect(sent).toContain('좌석별 상태 표시');
  expect(sent).not.toContain('삭제할 메모');
  expect(sent).not.toContain('app.notion.com');
});
