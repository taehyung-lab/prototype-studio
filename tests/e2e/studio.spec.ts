import { expect, test } from '@playwright/test';

test('운영팀은 의견만 남기고 개발자와 관리자는 합계 표시 시안을 확인한다', async ({ page }) => {
  await page.goto('/studio');
  await expect(page.getByRole('heading', { name: '환불 관리 개선' })).toBeVisible();
  const preview = page.getByRole('button', { name: '수정사항 반영' });
  await expect(preview).toHaveCount(0);
  await page.getByLabel('답글 입력').fill('선택을 해제할 때도 바뀌면 좋겠어요.');
  await page.getByRole('button', { name: '답글 등록' }).click();
  await expect(page.getByText('선택을 해제할 때도 바뀌면 좋겠어요.')).toBeVisible();
  await page.getByRole('button', { name: '개발자' }).click();
  await expect(page.getByText('80,000원', { exact: true })).toHaveCount(0);
  await preview.click();
  await expect(page.getByText('80,000원', { exact: true })).toBeVisible();
  await page.getByRole('checkbox', { name: '신청 1042' }).click();
  await expect(page.getByRole('status')).toContainText('50,000원');
  await page.getByRole('button', { name: '운영팀' }).click();
  await expect(preview).toHaveCount(0);
  await expect(page.getByRole('status')).not.toContainText('50,000원');
  await page.getByRole('button', { name: '관리자' }).click();
  await preview.click();
  await expect(page.getByRole('status')).toContainText('50,000원');
});
