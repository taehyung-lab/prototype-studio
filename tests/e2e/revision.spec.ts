import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
const click = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).click();
async function comment(p: Page, text: string) {
  await p.getByRole('tab', { name: /의견/ }).click();
  await p.getByLabel('의견 입력').fill(text);
  await click(p, '의견 등록');
  await expect(p.locator('.thread').getByText(text, { exact: true })).toBeVisible();
}
async function packet(p: Page) {
  await p.getByText('기타 옵션').click();
  const saved = p.waitForEvent('download');
  await click(p, 'AI 요청 다운로드');
  return JSON.parse(await readFile(await (await saved).path(), 'utf8'));
}
test('위치·답글을 선택한 경우에만 요청과 버전 근거로 보존', async ({ page: p }) => {
  await p.goto('/meetings/refund/studio');
  const f = p.frameLocator('iframe');
  await click(p, '의견 남기기');
  await f.getByRole('button', { name: '일괄 승인' }).click();
  await comment(p, '이 버튼 옆에 합계를 선택 즉시 표시해주세요');
  await click(p, '답글 달기');
  await p.getByLabel('답글 입력').fill('선택 해제도 포함');
  await click(p, '답글 등록');
  await expect(p.getByText('선택 해제도 포함')).toBeVisible();
  await comment(p, '제외할 전체 의견');
  await p.getByRole('checkbox', { name: '의견 2 반영' }).uncheck();
  await click(p, '수정사항 반영');
  const req = await packet(p);
  expect(req.base.version).toBe(1);
  expect(req.base.html).toContain('id="refund-approve-button"');
  expect(req.meeting.title).toBe('환불 관리 개선');
  expect(req.feedback).toHaveLength(1);
  expect(JSON.stringify(req)).not.toContain('제외할 전체 의견');
  const feedback = req.feedback[0];
  expect(feedback.scope).toBe('point');
  expect(feedback.replies).toEqual(['선택 해제도 포함']);
  expect(feedback.elements.map((el: { id: string }) => el.id)).toContain('refund-approve-button');
  expect(feedback.capture.png).toMatch(/^data:image\/png;base64,/);
  expect(feedback.position.anchor).toBe('일괄 승인');
  await p.getByRole('checkbox', { name: 'AI 없이 예시 사용' }).check();
  await click(p, '예시 시연 생성');
  await expect(f.locator('output')).toContainText('80,000원');
  await p.reload();
  await expect(p.locator('time')).toBeVisible();
  await p.getByText('버전 기록').click();
  await expect(p.getByText('선택 해제도 포함', { exact: true })).toBeVisible();
  await expect(p.getByText('제외할 전체 의견', { exact: true })).toHaveCount(0);
});
test('전체 의견은 임의의 위치를 붙이지 않고 모호한 문장을 확인한다', async ({ page: p }) => {
  await p.goto('/meetings/refund/studio');
  await comment(p, '이거 좀 크게 해주세요');
  await click(p, '수정사항 반영');
  await expect(p.getByRole('dialog')).toContainText('어떤 부분');
  await p.getByText('기타 옵션').click();
  await p.getByRole('checkbox', { name: 'AI 없이 예시 사용' }).check();
  await expect(p.getByRole('button', { name: '예시 시연 생성', exact: true })).toBeDisabled();
  await p.getByRole('checkbox', { name: 'AI 없이 예시 사용' }).uncheck();
  await p.getByText('기타 옵션').click();
  await expect(p.getByRole('button', { name: 'AI로 수정사항 반영', exact: true })).toBeDisabled();
  await p.getByLabel('추가 요청 (선택)').fill('일괄 승인 버튼의 글자 크기');
  const req = await packet(p);
  expect(req.feedback[0].scope).toBe('screen');
  expect(req.feedback[0].position).toBeUndefined();
  expect(req.feedback[0].elements).toEqual([]);
});
test('드래그 영역은 화면 요소와 실제 크기의 이미지로 보관한다', async ({ page: p }) => {
  await p.goto('/meetings/refund/studio');
  const f = p.frameLocator('iframe');
  await click(p, '의견 남기기');
  const row = (await f.locator('label').first().boundingBox())!;
  await p.mouse.move(row.x + 5, row.y + 4);
  await p.mouse.down();
  await p.mouse.move(row.x + 205, row.y + 48, { steps: 5 });
  await p.mouse.up();
  await expect(f.locator('[data-region]')).toHaveCount(1);
  await comment(p, '여백 조정');
  await p.reload();
  await click(p, '수정사항 반영');
  const req = await packet(p);
  const item = req.feedback[0];
  expect(item.scope).toBe('region');
  expect(item.elements.some((el: { id: string }) => el.id === 'refund-row-1')).toBeTruthy();
  const img = Buffer.from(item.capture.png.split(',')[1], 'base64');
  expect(img.readUInt32BE(16)).toBe(200);
  expect(img.readUInt32BE(20)).toBe(44);
});

test('새 의견을 쓰다 다른 대화를 열어도 요청과 기록에서 선택한 체크박스를 유지한다', async ({
  page: p,
}) => {
  await p.goto('/meetings/refund/studio');
  const f = p.frameLocator('iframe');
  await click(p, '의견 남기기');
  await f.getByRole('button', { name: '일괄 승인' }).click();
  await comment(p, '승인 버튼 색상');
  await click(p, '의견 남기기');
  await f.getByLabel('신청 1').click();
  await expect(p.getByAltText('선택한 화면', { exact: true })).toBeVisible();
  const png = await p.getByAltText('선택한 화면', { exact: true }).getAttribute('src');
  await p.getByLabel('의견 입력').fill('체크박스 크기');
  await click(p, '1 · 일괄 승인');
  await click(p, '의견 등록');
  await expect(p.locator('.thread').getByText('체크박스 크기')).toBeVisible();
  await click(p, '수정사항 반영');
  const item = (await packet(p)).feedback[1];
  expect(item.target).toBe('신청 1');
  expect(item.position.anchor).toBe('신청 1');
  expect(item.elements[0].id).toBe('refund-select-1');
  expect(item.capture.png).toBe(png);
  await p.getByRole('checkbox', { name: 'AI 없이 예시 사용' }).check();
  await click(p, '예시 시연 생성');
  await expect(p.locator('time')).toBeVisible();
  await p.getByText('버전 기록').click();
  await expect(p.locator('.history .source').filter({ hasText: '체크박스 크기' })).toContainText(
    '신청 1'
  );
});
