import { test, expect, type Page } from '@playwright/test';

// 회의 등록은 글·파일·링크 중 무엇이든 넣고 AI가 먼저 초안(제목·방향·안건)을 보여 준다.
// 확인하면 그 안건을 기준으로 자세히 정리하고 첫 시연까지 만든 뒤 시연 화면으로 간다.
const click = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).click();
const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/** AI·노션·피그마 응답을 가상 자료로 대신한다. minutes를 'fail'로 주면 자세한 정리가 실패한다. */
async function fakeServer(p: Page, minutes: 'ok' | 'fail' = 'ok') {
  await p.addInitScript(
    ({ png, minutes }) => {
      const original = window.fetch;
      const sent: { task: string; input: unknown }[] = [];
      window.fetch = async (url, init) => {
        if (url === '/__studio/notion')
          return Response.json({
            body: '운영팀: 환불 승인 전에 선택 합계를 보고 싶다\n개발팀: 버튼 옆에 표시하기로 합의',
          });
        if (url === '/__studio/figma') return Response.json({ image: png });
        if (url !== '/__studio/ai') return original(url, init);
        const request = JSON.parse(String(init?.body));
        sent.push(request);
        sessionStorage.setItem('sent', JSON.stringify(sent));
        if (request.task === 'agenda')
          return Response.json({
            title: '환불 합계 표시',
            summary: '선택 즉시 합계를 보여 준다',
            items: [
              { text: '선택 합계를 버튼 옆에 표시', status: '합의' },
              { text: '승인 창 확인 유지', status: '방향만 합의' },
            ],
          });
        if (request.task === 'minutes') {
          if (minutes === 'fail') return new Response(null, { status: 502 });
          const existing = request.input.existing as { id: string; text: string }[];
          return Response.json({
            title: '환불 합계 표시',
            summary: '선택 즉시 버튼 옆에 합계를 보여 준다',
            points: existing.map((e) => ({
              id: e.id,
              text: e.text + ' (자세히)',
              refs: ['S1:2'],
              status: '합의',
              owner: '개발팀',
              plan: { state: '', note: '', refs: [] },
            })),
            teams: [],
            tasks: '개발팀 · 합계 표시',
            questions: '',
          });
        }
        return Response.json({
          summary: '합계 표시 시연',
          accent: '#174399',
          screens: [
            {
              title: '환불 목록',
              items: [
                {
                  id: 'pick',
                  type: 'check',
                  label: '신청 1',
                  value: '30000',
                  required: false,
                  point: 'R1',
                },
                {
                  id: 'go',
                  type: 'button',
                  label: '일괄 승인',
                  value: '1',
                  required: false,
                  point: 'R2',
                },
              ],
            },
          ],
        });
      };
    },
    { png, minutes }
  );
}
const sent = (p: Page) =>
  p.evaluate(
    () => JSON.parse(sessionStorage.getItem('sent') ?? '[]') as { task: string; input: never }[]
  );

test('노션·피그마 링크만 넣어도 AI 초안을 보여 주고, 확인하면 자세한 정리와 시연까지 만든다', async ({
  page: p,
}) => {
  await fakeServer(p);
  await p.goto('/meetings');
  await click(p, '회의 등록');
  // 입력은 글 한 칸과 자료. 제목·회의일·참석 팀은 접힌 '더 알려 주기'에 있다.
  await expect(p.getByLabel('회의 제목')).toBeHidden();
  await p
    .getByLabel('자료 링크')
    .fill('https://www.notion.so/team/Refund-0123456789abcdef0123456789abcdef');
  await click(p, '링크 추가');
  await expect(p.getByText('노션 본문을 가져왔습니다.')).toBeVisible();
  await p.getByLabel('자료 링크').fill('https://www.figma.com/design/AbC123/refund?node-id=1-2');
  await click(p, '링크 추가');
  await expect(p.getByText('피그마 화면을 이미지로 가져왔습니다.')).toBeVisible();
  await click(p, 'AI로 정리하기');

  const dialog = p.getByRole('dialog', { name: '이렇게 정리할까요?' });
  await expect(dialog.getByLabel('회의 제목')).toHaveValue('환불 합계 표시');
  await expect(dialog.getByLabel('안건 1', { exact: true })).toHaveValue(
    '선택 합계를 버튼 옆에 표시'
  );
  await expect(dialog.getByText('방향만 합의')).toBeVisible();
  const [agenda] = await sent(p);
  expect(agenda!.task).toBe('agenda');
  expect(JSON.stringify(agenda!.input)).toContain('선택 합계를 보고 싶다');
  expect(JSON.stringify(agenda!.input)).toContain('data:image/');
  await dialog.getByLabel('안건 2', { exact: true }).fill('승인 창에서 최종 금액 확인');
  await click(p, '안건 추가');
  await dialog.getByLabel('안건 3', { exact: true }).fill('취소 버튼 유지');
  await click(p, '확인하고 시연 만들기');

  await expect(p).toHaveURL(/\/meetings\/[^/]+\/studio$/);
  await expect(p.frameLocator('iframe').getByText('일괄 승인')).toBeVisible();
  const [, minutes, design] = await sent(p);
  expect(minutes!.task).toBe('minutes');
  expect((minutes!.input as { existing: unknown }).existing).toEqual([
    { id: 'R1', text: '선택 합계를 버튼 옆에 표시' },
    { id: 'R2', text: '승인 창에서 최종 금액 확인' },
    { id: 'R3', text: '취소 버튼 유지' },
  ]);
  expect(JSON.stringify(minutes!.input)).toContain('data:image/');
  expect(design!.task).toBe('design');
  // 등록 때 붙인 시안 이미지는 첫 시연의 참고 자료로도 간다.
  expect(JSON.stringify(design!.input)).toContain('data:image/');

  await p.locator('button.back').click();
  await expect(p.getByRole('heading', { name: '환불 합계 표시' })).toBeVisible();
  await expect(p.getByText('승인 창에서 최종 금액 확인 (자세히)')).toBeVisible();
  const sources = p.getByRole('complementary', { name: '원본 및 참고 자료' });
  await expect(sources.getByText('Notion 본문')).toBeVisible();
});

test('자세한 정리가 실패해도 확인한 초안으로 회의가 남고 회의 조회에서 이어 간다', async ({
  page: p,
}) => {
  await fakeServer(p, 'fail');
  await p.goto('/meetings/new');
  await p.getByLabel('회의 내용').fill('운영팀: 환불 승인 전에 선택 합계를 보고 싶다');
  await click(p, 'AI로 정리하기');
  const dialog = p.getByRole('dialog', { name: '이렇게 정리할까요?' });
  await click(p, '확인하고 시연 만들기');
  await expect(dialog.getByRole('alert')).toContainText('자세한 정리에 실패');
  await click(p, '회의 조회로 이동');
  await expect(p.getByRole('heading', { name: '환불 합계 표시' })).toBeVisible();
  await expect(p.getByText('선택 합계를 버튼 옆에 표시')).toBeVisible();
  await expect(p.getByRole('button', { name: '프로토타입 생성' })).toBeVisible();
});

test('초안 창을 닫으면 입력이 남고, AI 없이 등록하면 AI를 부르지 않는다', async ({ page: p }) => {
  await fakeServer(p);
  await p.goto('/meetings/new');
  await p.getByLabel('회의 내용').fill('운영팀: 환불 승인 전에 선택 합계를 보고 싶다');
  await click(p, 'AI로 정리하기');
  await p
    .getByRole('dialog', { name: '이렇게 정리할까요?' })
    .getByRole('button', { name: '다시 입력' })
    .click();
  await expect(p.getByLabel('회의 내용')).toHaveValue(
    '운영팀: 환불 승인 전에 선택 합계를 보고 싶다'
  );
  await p.getByText('더 알려 주기').click();
  await p.getByLabel('회의 제목').fill('AI 없이 등록한 회의');
  await click(p, 'AI 없이 등록');
  await expect(p.getByRole('heading', { name: 'AI 없이 등록한 회의' })).toBeVisible();
  expect((await sent(p)).map((r) => r.task)).toEqual(['agenda']);
});
