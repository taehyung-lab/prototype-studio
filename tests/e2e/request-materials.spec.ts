import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

// 수정 요청은 화면 표시(여러 곳), 자료(파일·링크), 요청 글을 자유롭게 섞어 보낸다.
// 붙인 자료는 그 요청과 만든 버전에만 남고 회의 자료(추적표)에는 들어가지 않는다.
const click = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).click();
// 피그마에서 내보낸 시안 대신 쓰는 1×1 PNG(가상 자료).
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
async function packet(p: Page) {
  await p.getByText('기타 옵션').click();
  const saved = p.waitForEvent('download');
  await click(p, 'AI 요청 다운로드');
  return JSON.parse(await readFile(await (await saved).path(), 'utf8'));
}

test('수정 요청 하나에 화면 두 곳, 시안 이미지, 문서, 링크를 모아 보내고 버전 기록에 남긴다', async ({
  page: p,
}) => {
  await p.goto('/meetings/refund/studio');
  const f = p.frameLocator('iframe');
  const box = p.getByRole('region', { name: '수정 요청' });
  await click(p, '화면에 표시');
  await f.getByRole('button', { name: '일괄 승인' }).click();
  await box.getByLabel('표시 ① 메모').fill('시안처럼 합계를 버튼 옆에');
  await click(p, '화면에 표시');
  await f.locator('#screen-title').click();
  await expect(f.getByRole('button', { name: '표시 ①' })).toBeVisible();
  await expect(f.getByRole('button', { name: '표시 ②' })).toBeVisible();
  await box.getByLabel('자료 파일').setInputFiles([
    { name: 'figma-합계.png', mimeType: 'image/png', buffer: png },
    { name: '정책.md', mimeType: 'text/markdown', buffer: Buffer.from('# 정책\n합계는 원 단위') },
  ]);
  await box.getByLabel('자료 링크').fill('https://example.com/plan');
  await click(p, '링크 추가');
  await expect(box.getByText('figma-합계.png')).toBeVisible();
  await expect(box.getByText('https://example.com/plan')).toBeVisible();
  // 화면 표시는 운영팀과 주고받는 의견이 아니다.
  await expect(p.getByRole('tab', { name: '의견 0' })).toBeVisible();

  await click(p, '수정사항 반영');
  const dialog = p.getByRole('dialog');
  await expect(dialog).toContainText('화면 표시 2곳');
  await expect(dialog).toContainText('자료 3개');
  const req = await packet(p);
  expect(req.marks).toHaveLength(2);
  expect(req.marks[0]).toMatchObject({ label: '①', note: '시안처럼 합계를 버튼 옆에' });
  expect(req.marks[0].position.anchor).toBe('일괄 승인');
  expect(req.marks[0].elements.map((e: { id: string }) => e.id)).toContain('refund-approve-button');
  expect(req.marks[0].capture.png).toMatch(/^data:image\/png;base64,/);
  expect(req.marks[1].label).toBe('②');
  expect(req.materials.map((m: { name: string }) => m.name)).toEqual([
    'figma-합계.png',
    '정책.md',
    'https://example.com/plan',
  ]);
  expect(req.materials[0].image).toMatch(/^data:image\/(png|jpeg);base64,/);
  expect(req.materials[1].body).toContain('합계는 원 단위');
  expect(req.materials[2]).toMatchObject({ kind: 'link', link: 'https://example.com/plan' });
  expect(req.materials[2].image).toBeUndefined();

  await p.getByRole('checkbox', { name: 'AI 없이 예시 사용' }).check();
  await click(p, '예시 시연 생성');
  await expect(box.getByText('figma-합계.png')).toHaveCount(0);
  await expect(f.getByRole('button', { name: '표시 ①' })).toHaveCount(0);
  await p.reload();
  await p.getByText('버전 기록').click();
  const history = p.locator('.history');
  await expect(history).toContainText('① 시안처럼 합계를 버튼 옆에');
  await expect(history).toContainText('figma-합계.png');
  await expect(history).toContainText('정책.md');
  await expect(history).toContainText('https://example.com/plan');
  // 회의 자료(추적표 근거)는 그대로다.
  await p.goto('/meetings/refund');
  await expect(
    p.getByRole('complementary', { name: '원본 및 참고 자료' }).getByText('figma-합계.png')
  ).toHaveCount(0);
});

test('자료만 붙여도 보낼 수 있고, 피그마 링크는 읽은 화면 이미지로, 못 읽으면 링크로 남는다', async ({
  page: p,
}) => {
  await p.addInitScript(() => {
    const original = window.fetch;
    let calls = 0;
    window.fetch = async (url, init) => {
      if (url !== '/__studio/figma') return original(url, init);
      calls++;
      return calls === 1
        ? Response.json({
            image:
              'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
          })
        : new Response(null, { status: 502 });
    };
  });
  await p.goto('/meetings/refund/studio');
  const box = p.getByRole('region', { name: '수정 요청' });
  const figma = 'https://www.figma.com/design/AbC123/refund?node-id=1-2';
  await box.getByLabel('자료 링크').fill(figma);
  await click(p, '링크 추가');
  await expect(box.getByText('피그마 화면을 이미지로 가져왔습니다.')).toBeVisible();
  await box.getByLabel('자료 링크').fill(figma + '1');
  await click(p, '링크 추가');
  await expect(box.getByRole('alert')).toContainText('PNG로 내보내');
  await click(p, '수정사항 반영');
  const dialog = p.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'AI로 수정사항 반영' })).toBeEnabled();
  const req = await packet(p);
  expect(req.marks).toEqual([]);
  expect(req.request).toBe('');
  expect(req.materials[0]).toMatchObject({ kind: 'image', link: figma });
  expect(req.materials[0].image).toMatch(/^data:image\/(png|jpeg);base64,/);
  expect(req.materials[1]).toMatchObject({ kind: 'link', link: figma + '1' });
});

test('첫 시연 만들기에서도 자료를 붙여 보낸다', async ({ page: p }) => {
  await p.goto('/meetings');
  await click(p, '회의 등록');
  await p.getByLabel('회의 내용').fill('운영팀: 예약 화면 시안 공유');
  await click(p, 'AI 없이 등록');
  await click(p, '프로토타입 생성');
  const dialog = p.getByRole('dialog');
  await dialog
    .getByLabel('자료 파일')
    .setInputFiles([{ name: '예약-시안.png', mimeType: 'image/png', buffer: png }]);
  await expect(dialog.getByText('예약-시안.png')).toBeVisible();
  const req = await packet(p);
  expect(req.materials).toHaveLength(1);
  expect(req.materials[0].image).toMatch(/^data:image\/(png|jpeg);base64,/);
});
