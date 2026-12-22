import { test, expect, type Page } from '@playwright/test';
import { zipSync, strToU8 } from 'fflate';
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
test('조회 재진입은 읽기, 새로고침은 수정 초안 복원, 취소한 생성 창은 닫힘', async ({
  page: p,
}) => {
  await p.goto('/meetings');
  await p.getByText('회원 가입 개선').click();
  await button(p, '내용 수정').click();
  await button(p, '회의 목록').click();
  await p.getByText('회원 가입 개선').click();
  await expect(button(p, '내용 수정')).toBeVisible();
  await expect(button(p, '이어서 수정')).toHaveCount(0);
  await button(p, '내용 수정').click();
  await p.getByRole('textbox', { name: '핵심 요약' }).fill('작성 중인 문장');
  await p.reload();
  await expect(p.getByRole('textbox', { name: '핵심 요약' })).toHaveValue('작성 중인 문장');
  await p.goBack();
  await p.getByText('회원 가입 개선').click();
  await button(p, '이어서 수정').click();
  await expect(p.getByRole('textbox', { name: '핵심 요약' })).toHaveValue('작성 중인 문장');
  await button(p, '취소').click();
  await button(p, '프로토타입 생성').click();
  await button(p, '취소').click();
  await p.reload();
  await expect(button(p, '프로토타입 생성')).toBeVisible();
  await expect(p.getByRole('dialog')).toHaveCount(0);
});
test('잘못된 주소는 거절하고 링크 단독 등록 후 요구사항 보완', async ({ page: p }) => {
  // 노션·피그마 읽기는 가상 응답으로 실패시킨다(로컬 서버가 실제 브라우저를 열지 않게 페이지 안에서 막는다).
  await p.addInitScript(() => {
    const original = window.fetch;
    window.fetch = async (url, init) =>
      url === '/__studio/figma' || url === '/__studio/notion'
        ? new Response('{}', { status: 422 })
        : original(url, init);
  });
  await p.goto('/meetings/new');
  const link = p.getByLabel('자료 링크');
  await link.fill('javascript:alert(1)');
  await button(p, '링크 추가').click();
  await expect(p.getByText(/http 또는 https/).first()).toBeVisible();
  await link.fill('https://www.notion.so/plan');
  await button(p, '링크 추가').click();
  await link.fill('https://www.figma.com/design/example');
  await button(p, '링크 추가').click();
  await expect(p.getByText(/PNG로 내보내/)).toBeVisible();
  await button(p, 'AI 없이 등록').click();
  await expect(p.getByRole('heading', { name: 'www.notion.so' })).toBeVisible();
  await expect(p.getByRole('link', { name: /www.figma.com/ })).toHaveAttribute(
    'href',
    'https://www.figma.com/design/example'
  );
  await expect(button(p, '프로토타입 생성')).toHaveCount(0);
  await button(p, '내용 수정').click();
  await p.getByRole('textbox', { name: '핵심 요약' }).fill('예약 관리');
  await p.getByRole('textbox', { name: '요구사항 1', exact: true }).fill('예약 변경');
  await button(p, '수정 저장').click();
  await expect(button(p, '프로토타입 생성')).toBeVisible();
});
for (const ext of ['pdf', 'docx'])
  test(ext + ' 파일 단독 등록과 본문 추출', async ({ page: p }) => {
    const content = 'Meeting schedule';
    await p.setContent('<h1>' + content + '</h1>');
    const buffer =
      ext === 'pdf'
        ? await p.pdf()
        : Buffer.from(
            zipSync({
              'word/document.xml': strToU8(
                '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>' +
                  content +
                  '</w:t></w:r></w:p></w:body></w:document>'
              ),
            })
          );
    await p.goto('/meetings/new');
    await p
      .locator('input[type=file]')
      .setInputFiles({ name: '회의.' + ext, mimeType: 'application/octet-stream', buffer });
    await expect(p.getByText('회의.' + ext, { exact: true })).toBeVisible();
    await button(p, 'AI 없이 등록').click();
    await expect(p.getByRole('heading', { name: content })).toBeVisible();
  });
test('시연 빈 곳의 핀과 영역, 답글, 해결, 복구, Esc', async ({ page: p }) => {
  await p.goto('/meetings/refund/studio');
  const f = p.frameLocator('iframe');
  await f.getByRole('heading').waitFor();
  await button(p, '의견 남기기').click();
  await f.getByRole('heading').click();
  await p.getByLabel('의견 입력').fill('제목 수정');
  await button(p, '의견 등록').click();
  await f.getByRole('button', { name: '의견 1', exact: true }).click();
  await button(p, '답글 달기').click();
  await p.getByLabel('답글 입력').fill('확인했습니다');
  await button(p, '답글 등록').click();
  await expect(p.getByText('확인했습니다')).toBeVisible();
  await button(p, '해결').click();
  await expect(f.getByRole('button', { name: '의견 1' })).toHaveCount(0);
  await button(p, '해결된 의견 보기').click();
  await button(p, '다시 열기').click();
  await button(p, '의견 남기기').click();
  const box = (await p.locator('iframe').boundingBox())!;
  await p.mouse.move(box.x + 15, box.y + 12);
  await p.mouse.down();
  await p.mouse.move(box.x + 220, box.y + 94, { steps: 8 });
  await p.mouse.up();
  await p.getByLabel('의견 입력').fill('여백 검토');
  await button(p, '의견 등록').click();
  await expect(p.locator('.thread').getByText('여백 검토', { exact: true })).toBeVisible();
  await expect(f.getByRole('button', { name: '의견 2' })).toBeVisible();
  await expect(f.locator('[data-region]')).toHaveCount(1);
  await p.reload();
  await expect(f.locator('[data-region]')).toHaveCount(1);
  await expect(f.getByRole('button', { name: '의견 2' })).toBeVisible();
  await button(p, '의견 남기기').click();
  await p.keyboard.press('Escape');
  await expect(button(p, '의견 남기기')).toBeVisible();
});
test('시연이 있으면 목록에서 열고 핀을 숨겨 원래 버튼을 누를 수 있다', async ({ page: p }) => {
  await p.goto('/meetings');
  await button(p, '시연 열기').click();
  const f = p.frameLocator('iframe');
  await button(p, '의견 남기기').click();
  await f.getByRole('button', { name: '일괄 승인' }).click();
  await expect(f.getByRole('dialog')).toHaveCount(0);
  await p.getByLabel('의견 입력').fill('버튼 의견');
  await button(p, '의견 등록').click();
  await button(p, '핀 숨기기').click();
  await f.getByRole('button', { name: '일괄 승인' }).click();
  await expect(f.getByRole('dialog')).toBeVisible();
  await f.getByText('닫기').click();
  await button(p, '회의 조회').click();
  await button(p, '내용 수정').click();
  await p.getByRole('textbox', { name: '요구사항 1', exact: true }).fill('선택 즉시 합계 표시');
  await button(p, '수정 저장').click();
  await expect(p.locator('del')).toContainText('승인 창에서');
  await button(p, '변경사항 반영').click();
  await p.getByText('기타 옵션').click();
  await p.getByRole('checkbox', { name: 'AI 없이 예시 사용' }).check();
  await button(p, '예시 시연 생성').click();
  await expect(f.locator('output')).toContainText('80,000원');
  await expect(f.getByRole('button', { name: '의견 1' })).toHaveCount(0);
});
