import { expect, test } from '@playwright/test';
import { openMore } from './registration';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { unzipSync, strFromU8 } from 'fflate';

test('등록 초안과 수정본을 보존하고 내려받은 시연에서도 선택 금액이 바뀐다', async ({
  page,
  context,
}) => {
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await page.goto('/meetings');
  await click('회의 등록');
  await page.getByLabel('회의 내용').fill('운영팀: 환불 승인 창에서만 합계 표시');
  await openMore(page);
  await page.getByLabel('회의 제목').fill('선택 금액 검토');
  await page.reload();
  await expect(page.getByLabel('회의 제목')).toHaveValue('선택 금액 검토');
  await click('AI 없이 등록');
  await click('내용 수정');
  await page
    .getByRole('textbox', { name: '요구사항 1', exact: true })
    .fill('선택 즉시 버튼 옆에 합계 표시');
  await click('항목 추가');
  await page.getByRole('textbox', { name: '요구사항 2', exact: true }).fill('승인 전 확인');
  await click('수정 저장');
  await expect(page.getByRole('heading', { name: '선택 금액 검토' })).toBeVisible();
  await expect(page.getByText('승인 전 확인', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('승인 전 확인', { exact: true })).toBeVisible();
  await click('문서 다운로드');
  const markdown = page.waitForEvent('download');
  await click('Markdown');
  expect(await readFile(await (await markdown).path(), 'utf8')).toContain(
    '선택 즉시 버튼 옆에 합계 표시'
  );
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByText('승인 전 확인', { exact: true })).toBeVisible();
  await expect(page.getByText('원본 및 참고 자료')).toBeHidden();
  expect((await page.pdf()).length).toBeGreaterThan(1000);
  await page.emulateMedia({ media: 'screen' });
  await click('문서 다운로드');
  const doc = page.waitForEvent('download');
  await click('Word');
  expect(
    strFromU8(unzipSync(await readFile(await (await doc).path()))['word/document.xml']!)
  ).toContain('승인 전 확인');
  await click('프로토타입 생성');
  await page.getByText('기타 옵션').click();
  await page.getByRole('checkbox', { name: 'AI 없이 예시 사용' }).check();
  await click('예시 시연 생성');
  const frame = page.frameLocator('iframe');
  await expect(frame.getByText('80,000원', { exact: true })).toBeVisible();

  await expect(page.getByRole('button', { name: /R2.*승인 전 확인/ })).toBeVisible();
  await frame.getByLabel('신청 1').uncheck();
  await expect(frame.locator('output')).toContainText('50,000원');
  await frame.getByRole('button', { name: '일괄 승인' }).click();
  await expect(frame.getByRole('dialog')).toContainText('50,000원');
  await frame.getByText('닫기').click();
  await expect(frame.getByLabel('신청 1')).not.toBeChecked();
  const download = page.waitForEvent('download');
  await click('HTML 다운로드');
  const path = await (await download).path();
  const file = await context.newPage();
  await context.setOffline(true);
  const html = path + '.html';
  await (await import('node:fs/promises')).copyFile(path, html);
  await file.goto(pathToFileURL(html).href);
  await file.getByLabel('신청 1').uncheck();
  await expect(file.locator('output')).toContainText('50,000원');
  await file.getByRole('button', { name: '일괄 승인' }).click();
  await expect(file.getByRole('dialog')).toContainText('50,000원');
  await context.setOffline(false);
  await page.goBack();
  await expect(page.getByRole('heading', { name: '선택 금액 검토' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: '회의 목록' })).toBeVisible();
});
test('검색에서 시연 바로 열기, 위치별 의견과 버전 복원', async ({ page }) => {
  await page.goto('/meetings');
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await page.getByLabel('회의 제목').fill('환불');
  await click('검색');
  await expect(page.getByText('회원 가입 개선')).toHaveCount(0);
  await page.getByText('시연 열기', { exact: true }).click();
  await click('의견 남기기');
  await page.frameLocator('iframe').getByRole('button', { name: '일괄 승인' }).click();
  await page.getByLabel('의견 입력').fill('합계를 선택 즉시 표시해주세요');
  await click('의견 등록');
  await click('수정사항 반영');
  await page.getByText('기타 옵션').click();
  await page.getByRole('checkbox', { name: 'AI 없이 예시 사용' }).check();
  await click('예시 시연 생성');
  await expect(page.frameLocator('iframe').locator('output')).toContainText('80,000원');
  await page.reload();
  await page.getByLabel('시연 버전').click();
  await page.getByRole('option', { name: 'v1', exact: true }).click();
  await page.getByRole('tab', { name: /의견/ }).click();
  await expect(page.getByText('합계를 선택 즉시 표시해주세요', { exact: true })).toBeVisible();
  await expect(page.frameLocator('iframe').locator('output')).not.toContainText('80,000원');
  await page.goBack();
  await expect(page.getByLabel('회의 제목')).toHaveValue('환불');
});

test('링크와 파일 원문과 사용자 점검표를 분리한다', async ({ page }) => {
  await page.goto('/meetings/new');

  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await page.getByLabel('자료 링크').fill('https://example.org/plan');
  await click('링크 추가');

  await page.locator('input[type=file]').setInputFiles([
    { name: '참고.md', mimeType: 'text/markdown', buffer: Buffer.from('예약 변경') },
    { name: '기록.txt', mimeType: 'text/plain', buffer: Buffer.from('기존 예약은 유지') },
  ]);
  await expect(page.getByText('기록.txt', { exact: true })).toBeVisible();
  await click('AI 없이 등록');
  // 등록 화면에도 같은 파일 이름이 있으므로 회의 화면이 열린 뒤에 누른다.
  await expect(page.getByRole('button', { name: '내용 수정' })).toBeVisible();
  await page.getByText('기록.txt', { exact: true }).click();
  await expect(page.locator('.original:visible')).toHaveText('기존 예약은 유지');
  await click('프로토타입 생성');
  await page.getByText('기타 옵션').click();
  await page.getByRole('checkbox', { name: 'AI 없이 예시 사용' }).check();
  await click('예시 시연 생성');
  const frame = page.frameLocator('iframe');
  await frame.getByText('기존 예약은 유지').click();
  await frame.getByRole('button', { name: '점검 결과' }).click();
  await expect(frame.getByRole('dialog')).toContainText('1 / 2건 확인');
  await page.goto('/meetings/new');
  await expect(page.getByLabel('회의 내용')).toHaveValue('');
  await expect(page.getByText('기록.txt', { exact: true })).toHaveCount(0);
});

test('모바일 목록에서 가입 시연을 만들고 이메일과 약관을 확인한다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 820 });
  await page.goto('/meetings');
  await expect(page.getByRole('button', { name: '프로토타입 생성' })).toHaveCount(0);
  await page.getByText('회원 가입 개선', { exact: true }).click();
  await page.getByRole('button', { name: '프로토타입 생성' }).click();
  await page.getByText('기타 옵션').click();
  await page.getByRole('checkbox', { name: 'AI 없이 예시 사용' }).check();
  await page.getByRole('button', { name: '예시 시연 생성', exact: true }).click();
  const frame = page.frameLocator('iframe');
  await frame.getByRole('button', { name: '가입하기' }).click();
  await expect(frame.getByRole('dialog')).not.toBeVisible();
  await frame.getByLabel('이메일').fill('demo@example.org');
  await frame.getByRole('checkbox').check();
  await frame.getByRole('button', { name: '가입하기' }).click();
  await expect(frame.getByRole('dialog')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('등록 직후 뒤로가면 새로고침 없이 목록에 새 회의가 한 번만 나타난다', async ({ page }) => {
  await page.goto('/meetings');
  await expect(page.getByText('총 2건')).toBeVisible();
  await page.getByRole('button', { name: '회의 등록' }).click();
  await expect(page.getByRole('heading', { name: '회의 등록' })).toBeVisible();
  await openMore(page);
  await page.getByLabel('회의 제목').fill('예약 일정 검토');
  await page.getByLabel('회의 내용').fill('운영팀: 회의 하루 전 알림\n개발팀 담당: 예약 일정 수정');
  await page.getByRole('button', { name: 'AI 없이 등록' }).click();
  await expect(page.getByRole('heading', { name: '예약 일정 검토' })).toBeVisible();
  await page.goBack();
  await expect(page.getByText('총 3건')).toBeVisible();
  await expect(page.getByText('예약 일정 검토', { exact: true })).toHaveCount(1);
});
