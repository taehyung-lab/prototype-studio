import { test, expect } from '@playwright/test';
test('회의별로 팀 발췌, 댓글과 공개 버전을 분리한다', async ({ page: p }) => {
  await p.goto('/docs/meeting-cycle.html');
  const click = (name: string) => p.getByRole('button', { name, exact: true }).click();
  const has = async (s: string) => expect(p.locator('body')).toContainText(s);
  await click('회의 등록');
  await p.getByLabel('회의 제목').fill('환불 흐름 확인');
  await p
    .getByLabel('회의 내용')
    .fill('운영팀 김: 합계 표시가 필요해요.\n개발팀 이: 승인 전 합계 적용 예정\n담당 미정입니다.');
  await p.getByLabel('참고 링크').fill('https://www.notion.so/example');
  await p.getByLabel('참조 문서 본문').fill('기획팀 박: 취소 조건 확인');
  await click('등록하고 팀별 정리');
  for (const s of ['합계 표시', '승인 전 합계', '취소 조건', '담당 미정', '본문 미확인'])
    await has(s);
  await click('시연 준비');
  await click('시연 시작');
  await p.getByLabel('시연 역할').selectOption('운영팀');
  await p.getByLabel('코멘트 입력').fill('선택과 동시에 보여주세요');
  await click('등록');
  await expect(p.getByText('수정사항 반영', { exact: true })).toHaveCount(0);
  await p.getByLabel('시연 역할').selectOption('개발자');
  await click('수정사항 반영');
  await click('팀에 공개');
  await p.getByLabel('시연 역할').selectOption('운영팀');
  await has('80,000원');
  await click('회의 목록');
  await p.reload();
  await click('환불 흐름 확인');
  await click('시연과 대화');
  await has('선택과 동시에 보여주세요');
  await has('80,000원');
  await click('회의 목록');
  await click('환불 관리 개선');
  await expect(p.locator('body')).not.toContainText('선택과 동시에 보여주세요');
  for (const width of [375, 1280]) {
    await p.setViewportSize({ width, height: 900 });
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});
test('링크만으로 정리하지 않고 문서 본문으로 직접 시연을 구성한다', async ({ page }) => {
  await page.goto('/docs/meeting-cycle.html');
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await click('회의 등록');
  await page.getByLabel('회의 제목').fill('가입 완료 안내');
  await page.getByLabel('참고 링크').fill('https://example.org/');
  await click('등록하고 팀별 정리');
  await expect(page.getByRole('alert')).toContainText('참조 문서 본문');
  await page
    .locator('#file')
    .setInputFiles({
      name: '회의.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from('기획팀: 가입 후 메일 안내'),
    });
  await expect(page.getByLabel('참조 문서 본문')).toHaveValue(/메일 안내/);
  await click('등록하고 팀별 정리');
  await click('시연 준비');
  await page.getByLabel('버튼 이름').fill('가입 신청');
  await page.getByLabel('눌렀을 때 표시할 내용').fill('메일을 확인하세요');
  await click('시연 시작');
  await click('가입 신청');
  await expect(page.getByText('메일을 확인하세요')).toBeVisible();
});
