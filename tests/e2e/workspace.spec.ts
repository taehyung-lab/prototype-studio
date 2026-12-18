import { test, expect } from '@playwright/test';
test('HTML 자료에서는 화면 본문만 읽고 노션 원문은 검토 후 정리에 사용한다', async ({ page }) => {
  await page.addInitScript(() => {
    const original = window.fetch;
    window.fetch = async (url, init) => {
      if (url === '/__studio/notion')
        return Response.json({ body: '기획팀은 좌석별 확인을 요청했다.' });
      if (url === '/__studio/ai') return Response.json({ code: 'timeout' }, { status: 504 });
      return original(url, init);
    };
  });
  await page.goto('/meetings/new');
  await page
    .locator('[type=file]')
    .setInputFiles({
      name: 'test.html',
      mimeType: 'text/html',
      buffer: Buffer.from(
        '<style>secret-style</style><h1>신청 순서</h1><script>alert("bad")</script><p>신청서 확인</p>'
      ),
    });
  await expect(page.getByText('test.html', { exact: true })).toBeVisible();
  await page
    .getByLabel(/Notion/)
    .fill('https://app.notion.com/p/test-00000000000000000000000000000001');
  await page.getByRole('button', { name: '노션 본문 가져오기' }).click();
  await expect(page.getByLabel('참고 문서 본문', { exact: true })).toHaveValue(/좌석별/);
  await page.getByRole('checkbox', { name: /AI로 회의 정리/ }).check();
  await page.getByText('회의 등록하기').click();
  await expect(page.getByText(/시간을 초과/)).toBeVisible();
  await page.getByRole('checkbox', { name: /AI로 회의 정리/ }).uncheck();
  await page.getByText('회의 등록하기').click();
  await expect(page.getByText('내용 수정')).toBeVisible();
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
  await page.getByText('AI로 시연 생성').click();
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
