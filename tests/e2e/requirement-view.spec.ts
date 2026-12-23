import { expect, test } from './studio-test';

// 가상 환불 시연: 목록 화면과 승인 창 두 화면. R1은 두 곳(목록 합계, 승인 창 합계), R2는 승인 창에만 있다.
const html =
  '<section data-screen="list"><input type="text" id="memo" aria-label="메모">' +
  '<div data-point="R1" id="total-list" aria-label="목록 합계">목록 합계</div>' +
  '<button data-go="confirm">승인 창 열기</button></section>' +
  '<section data-screen="confirm"><div data-point="R2" id="pick" aria-label="선택한 건">선택한 건</div>' +
  '<div data-point="R1" id="total-confirm" aria-label="승인 창 합계">승인 창 합계</div>' +
  '<button data-go="list">닫기</button></section>';

test('요구사항을 눌러 시연에서 보고, 원래 화면으로 한 번에 돌아온다', async ({ page }) => {
  await page.addInitScript((layout) => {
    const original = window.fetch;
    // 같은 화면이면 새 버전을 만들지 않으므로 두 번째부터는 닫기 버튼 문구를 바꿔 돌려준다.
    let count = 0;
    window.fetch = async (url, init) => {
      if (url !== '/__studio/ai') return original(url, init);
      const next = count++ ? layout.replace('닫기', '창 닫기') : layout;
      return Response.json({ summary: '두 화면 시연', html: next, css: '' });
    };
  }, html);
  await page.goto('/meetings/refund/studio');
  await page.getByText('수정사항 반영').click();
  await page.getByRole('checkbox', { name: /자유 레이아웃/ }).check();
  await page.getByText('AI로 수정사항 반영').click();
  await expect(page.getByLabel('시연 버전')).toContainText('v2');

  const frame = page.frameLocator('iframe');
  const row = (key: string) => page.getByRole('group', { name: new RegExp('^' + key + ' ') });
  const title = (key: string) => row(key).locator('.check-title');
  const bar = page.getByRole('status', { name: '보는 중인 요구사항' });
  const back = page.getByRole('button', { name: '원래 화면으로' });
  const memo = frame.getByLabel('메모');
  await memo.fill('확인 중');

  // 승인 창에만 있는 R2를 누르면 그 화면으로 가고, 무엇을 보는지 띠와 줄 선택으로 알린다.
  await title('R2').click();
  await expect(bar).toContainText('R2');
  await expect(bar).toContainText('보는 중');
  await expect(row('R2')).toHaveAttribute('aria-current', 'true');
  await expect(frame.locator('#pick')).toBeVisible();
  await expect(frame.locator('#pick')).toHaveClass(/viewing/);
  await expect(memo).toBeHidden();

  // 원래 화면으로: 누르기 직전 화면과 입력값이 그대로 돌아오고 표시가 모두 사라진다.
  await back.click();
  await expect(memo).toBeVisible();
  await expect(memo).toHaveValue('확인 중');
  await expect(bar).toHaveCount(0);
  await expect(frame.locator('.viewing')).toHaveCount(0);
  await expect(row('R2')).not.toHaveAttribute('aria-current', 'true');

  // 두 곳에 있는 R1은 위치를 차례로 본다. Esc로도 돌아온다.
  await title('R1').click();
  await expect(bar).toContainText('위치 1/2');
  await expect(frame.locator('#total-list')).toHaveClass(/viewing/);
  await bar.getByRole('button', { name: '다음 위치' }).click();
  await expect(bar).toContainText('위치 2/2');
  await expect(frame.locator('#total-confirm')).toBeVisible();
  await expect(frame.locator('#total-confirm')).toHaveClass(/viewing/);
  await expect(frame.locator('#total-list')).not.toHaveClass(/viewing/);
  await expect(memo).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(memo).toBeVisible();
  await expect(bar).toHaveCount(0);

  // 보는 중에 다른 요구사항으로 옮겨도, 돌아가면 처음 누르기 전 화면으로 간다.
  await title('R1').click();
  await bar.getByRole('button', { name: '다음 위치' }).click();
  await title('R2').click();
  await expect(bar).toContainText('R2');
  await expect(frame.locator('#total-confirm')).not.toHaveClass(/viewing/);
  await back.click();
  await expect(memo).toBeVisible();
  await expect(memo).toHaveValue('확인 중');

  // 시연 안을 눌러 포커스가 시연에 있어도 Esc로 돌아간다.
  await title('R2').click();
  await frame.locator('#pick').click();
  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(0);
  await expect(memo).toBeVisible();

  // 띠가 떠도 시연 틀은 회색 영역 안에 머문다.
  await title('R2').click();
  // 스크롤 중에도 어긋나지 않게 두 위치를 같은 순간에 잰다.
  const overflow = await page.locator('.canvas').evaluate((canvas) => {
    const shown = canvas.querySelector('iframe')!.getBoundingClientRect();
    return shown.bottom - canvas.getBoundingClientRect().bottom;
  });
  expect(overflow).toBeLessThanOrEqual(0);
  await back.click();

  // 같은 줄을 한 번 더 누르면 돌아간다.
  await title('R2').click();
  await expect(memo).toBeHidden();
  await title('R2').click();
  await expect(memo).toBeVisible();
  await expect(bar).toHaveCount(0);

  // 보는 중에 새 버전을 만들면 시연이 새로 열리므로 보기도 끝난다.
  await title('R2').click();
  await expect(bar).toContainText('R2');
  await page.getByText('수정사항 반영').click();
  await page.getByRole('checkbox', { name: /자유 레이아웃/ }).check();
  await page.getByText('AI로 수정사항 반영').click();
  await expect(page.getByLabel('시연 버전')).toContainText('v3');
  await expect(bar).toHaveCount(0);
  await expect(row('R2')).not.toHaveAttribute('aria-current', 'true');
});
