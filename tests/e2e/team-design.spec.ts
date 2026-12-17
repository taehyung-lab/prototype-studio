import { expect, test } from '@playwright/test';

test.beforeEach(({ page }) => {
  page.on('pageerror', (error) => {
    throw error;
  });
});

test('회의 자료를 저장한 뒤 실행 대기 중에도 목록에 복귀하고 원문과 결과를 대조한다', async ({
  page,
}) => {
  await page.goto('/docs/team-design.html');
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await click('회의 등록');
  await page.getByLabel('회의 제목').fill('선택 금액 검토');
  await page
    .getByLabel('회의 내용')
    .fill('운영팀: 선택한 금액을 확인하고 싶어요.\n개발팀: 승인 창에 합계를 표시합니다.');
  await click('등록하고 정리 요청');
  await expect(page.getByText('개발자 PC 연결 대기', { exact: true })).toBeVisible();
  await click('회의 목록');
  await page.getByText('선택 금액 검토', { exact: true }).click();
  await click('실행 결과 예시 보기');
  await expect(page.getByText('선택한 금액을 확인하고 싶어요.', { exact: true })).toBeVisible();
  await click('환불 예시로 시연 시작');
  await click('운영팀');
  await page.getByLabel('답글 입력').fill('합계를 선택할 때 보여주세요');
  await click('답글 등록');
  await click('개발자');
  await click('수정사항 반영');
  await click('팀에 공개');
  await click('공개하기');
  await expect(page.getByText('80,000원', { exact: true })).toBeVisible();
});
test('운영팀 댓글과 개발자 공개를 분리하고 공개 후에만 합계가 보인다', async ({ page }) => {
  await page.goto('/docs/team-design.html');
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await page.getByText('환불 관리 개선', { exact: true }).click();
  await click('시연과 대화');
  await click('운영팀');
  await click('v1');
  await expect(page.getByLabel('답글 입력')).toBeVisible();
  await page.getByLabel('답글 입력').fill('버튼 옆에 표시해 주세요');
  await click('답글 등록');
  await expect(page.getByText('버튼 옆에 표시해 주세요')).toBeVisible();
  const apply = page.getByRole('button', { name: '수정사항 반영' });
  await expect(apply).toHaveCount(0);
  await click('개발자');
  await apply.click();
  await click('운영팀');
  await expect(page.getByText('80,000원', { exact: true })).toHaveCount(0);
  await click('관리자');
  await click('팀에 공개');
  await click('공개하기');
  await click('운영팀');
  await expect(page.getByText('80,000원', { exact: true })).toBeVisible();
  await click('v1');
  await expect(page.getByLabel('답글 입력')).toHaveCount(0);
  await click('v2');
  await expect(page.getByLabel('답글 입력')).toBeVisible();
  await click('v1');
  await expect(page.getByText('80,000원', { exact: true })).toHaveCount(0);
});
test('참고 링크만으로는 자료를 읽은 것으로 처리하지 않는다', async ({ page }) => {
  await page.goto('/docs/team-design.html');
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await click('회의 등록');
  await page.getByLabel('회의 제목').fill('기획 검토');
  await page.getByLabel('Notion 또는 Figma 주소').fill('https://example.org/plan');
  await click('등록하고 정리 요청');
  await expect(page.getByLabel('회의 내용')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('참고 문서 본문').fill('기획팀: 승인 전 확인');
  await click('등록하고 정리 요청');
  await click('실행 결과 예시 보기');
  await expect(page.getByText('승인 전 확인')).toBeVisible();
});
test('시안 작성 뒤 새 의견이 오면 검토 전에는 공개할 수 없다', async ({ page }) => {
  await page.goto('/docs/team-design.html');
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await page.getByText('환불 관리 개선', { exact: true }).click();
  await click('시연과 대화');
  await click('수정사항 반영');
  await click('운영팀');
  await page.getByLabel('답글 입력').fill('금액 외에 건수도 보여주세요');
  await click('답글 등록');
  await click('개발자');
  await expect(page.getByRole('button', { name: '팀에 공개' })).toHaveCount(0);
  await expect(page.getByText(/새 의견/)).toBeVisible();
});
