import { expect, test } from '@playwright/test';
import { registerWithAI } from './registration';
import { copyFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

test('AI 정리 → 수정한 요구사항 → 동작하는 시연 → 위치 의견으로 새 버전', async ({
  page,
  context,
}) => {
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await page.addInitScript(() => {
    const requests: string[] = [];
    const original = window.fetch;
    window.fetch = async (url, init) => {
      if (url !== '/__studio/ai') return original(url, init);
      // 새 등록 흐름의 빠른 초안과 등록 직후 자동 시연은 quick-registration.spec.ts가 검사한다.
      // 여기서는 빈 초안을 돌려주고 자동 시연을 실패시켜 회의 조회에서 이어 간다(기록하지 않는다).
      const { task: shimTask } = JSON.parse(String(init?.body));
      if (shimTask === 'agenda') {
        sessionStorage.setItem('registering', '1');
        return Response.json({ title: '가상 회의', summary: '', items: [] });
      }
      if (shimTask !== 'minutes' && sessionStorage.getItem('registering')) {
        sessionStorage.removeItem('registering');
        return new Response(null, { status: 502 });
      }
      const body = String(init?.body);
      requests.push(body);
      const label = requests.length === 3 ? '예약 확정' : '예약하기';
      sessionStorage.setItem('requests', JSON.stringify(requests));
      return Response.json(
        requests.length === 1
          ? {
              title: '공간 예약',
              summary: '운영팀이 예약을 요청함',
              points: [
                {
                  id: '',
                  text: '예약 버튼',
                  refs: ['S1:1'],
                  status: '합의',
                  owner: '',
                  plan: { state: '', note: '', refs: [] },
                },
              ],
              teams: [],
              tasks: '개발팀 · 민지 · 화면 제작',
              questions: '마감 시간 미정',
            }
          : {
              summary: label,
              accent: '#174399',
              screens: [
                {
                  title: '예약',
                  items: [
                    {
                      id: 'email',
                      type: 'email',
                      label: '연락처',
                      value: '',
                      required: false,
                      point: 'R1',
                    },
                    {
                      id: 'echo',
                      type: 'output',
                      label: '연락처 {{email}}',
                      value: '',
                      required: false,
                      point: 'R1',
                    },
                    { id: 'book', type: 'button', label, value: '2', required: false, point: 'R1' },
                  ],
                },
                {
                  title: '완료',
                  items: [
                    {
                      id: 'again',
                      type: 'button',
                      label: '처음으로',
                      value: '1',
                      required: false,
                      point: 'R1',
                    },
                  ],
                },
              ],
            }
      );
    };
  });
  const request = (index: number) =>
    page.evaluate((i) => JSON.parse(sessionStorage.getItem('requests')!)[i], index);
  await page.goto('/meetings');
  await click('회의 등록');
  await page.getByLabel('회의 내용').fill('운영팀 공간 예약 제안');
  await page.getByLabel('자료 링크').fill('https://example.com/private');
  await click('링크 추가');
  await registerWithAI(page);
  await expect(page.getByText('개발팀 · 민지 · 화면 제작')).toBeVisible();
  await expect(page.getByText(/Codex가 정리한 초안/)).toHaveCount(0);
  const sources = page.getByRole('complementary', { name: '원본 및 참고 자료' });
  await expect(sources.getByText('AI 정리에 사용한 본문 1건')).toBeVisible();
  await expect(sources.getByText('링크만 저장 · 본문 미포함')).toBeVisible();
  await expect(sources.locator('summary').getByText('운영팀 공간 예약 제안')).toBeVisible();
  expect(await request(0)).toContain('운영팀 공간 예약 제안');
  expect(await request(0)).not.toContain('example.com');
  await click('내용 수정');
  await page.getByRole('textbox', { name: '요구사항 1', exact: true }).fill('저장한 예약 조건');
  await click('수정 저장');
  await click('프로토타입 생성');
  await click('AI로 시연 생성');
  const frame = page.frameLocator('iframe');
  await frame.getByText('예약하기').click();
  await frame.getByText('처음으로').click();
  expect(await request(1)).toContain('저장한 예약 조건');
  await frame.getByLabel('연락처').fill('sample@example.test');
  await expect(frame.locator('output')).toContainText('sample@example.test');
  await click('의견 남기기');
  await frame.locator('output').click();
  await page.getByLabel(/의견 입력/).fill('연락처 결과');
  await click('의견 등록');
  await frame.getByText('예약하기').click();
  await expect(frame.getByRole('button', { name: '의견 1' })).toHaveCount(0);
  await page.getByRole('button', { name: /1 · .*연락처/ }).click();
  await expect(frame.getByText('예약하기')).toBeVisible();
  await click('의견 남기기');
  await frame.getByText('예약하기').click();
  await page.getByLabel(/의견 입력/).fill('예약 확정으로 변경');
  await click('의견 등록');
  await click('수정사항 반영');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('시연 유형')).toBeHidden();
  await expect(dialog.getByText('AI 요청 다운로드')).toBeHidden();
  await expect(dialog.getByRole('button', { name: '시연 생성', exact: true })).toHaveCount(0);
  await dialog.getByLabel('추가 요청 (선택)').fill('예약 버튼을 강조해주세요');
  await click('AI로 수정사항 반영');
  await expect(frame.getByText('예약 확정')).toBeVisible();
  expect(await request(2)).toContain('예약 버튼을 강조해주세요');
  await expect(frame.getByText('예약 확정')).toBeVisible();
  expect(await request(2)).not.toContain('sample@example.test');
  expect(await request(2)).toContain('예약 확정으로 변경');
  expect(await request(2)).toContain('data:image/png;base64,');
  expect(await request(2)).toContain('예약하기');
  await page.reload();
  await expect(frame.getByText('예약 확정')).toBeVisible();
  const download = page.waitForEvent('download');
  await click('HTML 다운로드');
  const path = await (await download).path();
  await copyFile(path, path + '.html');
  const file = await context.newPage();
  await context.setOffline(true);
  await file.goto(pathToFileURL(path + '.html').href);
  await file.getByText('예약 확정').click();
  await expect(file.getByText('완료')).toBeVisible();
});

test('AI 응답 오류가 나면 기존 시연 유지', async ({ page }) => {
  await page.addInitScript(() => {
    const original = window.fetch;
    window.fetch = async (url, init) =>
      url === '/__studio/ai' ? Response.json({ screens: [] }) : original(url, init);
  });
  await page.goto('/meetings/refund/studio');
  await page.getByText('수정사항 반영').click();
  await page.getByText('AI로 수정사항 반영').click();
  await expect(page.getByRole('alert')).toContainText('AI');
  await page.reload();
  await expect(page.getByLabel('시연 버전')).toContainText('v1');
});

test('다른 사이트에서 시작한 요청은 Codex 실행 전에 거절한다', async ({ request }) => {
  const res = await request.post('/__studio/ai', {
    headers: { origin: 'https://example.com', 'sec-fetch-site': 'cross-site' },
    data: { task: 'invalid' },
  });
  expect(res.status()).toBe(403);
});
test('AI 요약 실패 시 입력을 유지하고 원문 등록을 계속한다', async ({ page }) => {
  await page.addInitScript(() => {
    const original = window.fetch;
    window.fetch = async (url, init) =>
      url === '/__studio/ai' ? new Response(null, { status: 502 }) : original(url, init);
  });
  await page.goto('/meetings');
  await page.getByText('회의 등록', { exact: true }).click();
  await page.getByLabel('회의 내용').fill('복구할 회의 내용');
  await page.getByRole('button', { name: 'AI로 정리하기', exact: true }).click();
  await expect(page.getByText(/AI 초안을 만들지 못했습니다/)).toBeVisible();
  await expect(page.getByLabel('회의 내용')).toHaveValue('복구할 회의 내용');
  await page.getByRole('button', { name: 'AI 없이 등록', exact: true }).click();
  await expect(page.getByRole('heading', { name: '복구할 회의 내용' })).toBeVisible();
});

for (const id of ['count', 'total']) {
  test('합계 계산 이름을 입력란에 사용한 AI 응답 거절 ' + id, async ({ page }) => {
    await page.addInitScript((id) => {
      const original = window.fetch;
      window.fetch = async (url, init) =>
        url === '/__studio/ai'
          ? Response.json({
              summary: '인원',
              accent: '#115599',
              screens: [
                {
                  title: '예약',
                  items: [
                    {
                      id,
                      type: 'number',
                      label: '예약 인원',
                      value: '',
                      required: false,
                      point: 'R1',
                    },
                    {
                      id: 'guests',
                      type: 'output',
                      label: '예약 인원 {{' + id + '}}명',
                      value: '',
                      required: false,
                      point: 'R1',
                    },
                  ],
                },
              ],
            })
          : original(url, init);
    }, id);
    await page.goto('/meetings/refund/studio');
    await page.getByText('수정사항 반영').click();
    await page.getByText('AI로 수정사항 반영').click();
    await expect(page.getByRole('alert')).toContainText('AI');
    await page.reload();
    await expect(page.getByLabel('시연 버전')).toContainText('v1');
  });
}
