import { expect, type Page } from '@playwright/test';

// 회의 등록 화면을 쓰는 검사들의 공통 조작.
// 등록은 'AI로 정리하기'(초안 → 확인 → 자세히 정리 → 시연) 또는 'AI 없이 등록'이다.

/** 접혀 있는 '더 알려 주기'(회의 제목·회의일·글의 자료 종류·참석 팀)를 펼친다. */
export async function openMore(page: Page) {
  const more = page.locator('details.more');
  if ((await more.getAttribute('open')) === null) await more.locator('summary').click();
}

/** 가짜 AI의 빠른 초안 응답. 가짜 fetch 안에서 task가 'agenda'일 때 돌려준다. */
export const fakeAgenda = {
  title: '가상 회의',
  summary: '가상 방향',
  items: [{ text: '가상 안건', status: '합의' }],
};

/**
 * 'AI로 정리하기' → 초안 확인 → 자세히 정리 → 시연 만들기.
 * 시연 생성까지 성공하면 시연 화면에서, 실패하면 '회의 조회로 이동'으로 회의 조회 화면에 도착한다.
 */
export async function registerWithAI(page: Page) {
  await page.getByRole('button', { name: 'AI로 정리하기', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '이렇게 정리할까요?' });
  await dialog.getByRole('button', { name: '확인하고 시연 만들기' }).click();
  const toMeeting = dialog.getByRole('button', { name: '회의 조회로 이동' });
  await expect(toMeeting.or(page.getByTitle('시연 화면', { exact: true }))).toBeVisible();
  if (await toMeeting.isVisible()) await toMeeting.click();
  else await page.locator('button.back').click();
  await expect(page.getByRole('button', { name: '내용 수정' })).toBeVisible();
}
