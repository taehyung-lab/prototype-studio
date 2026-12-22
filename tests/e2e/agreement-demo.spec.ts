import { expect, test } from '@playwright/test';
import { registerWithAI } from './registration';
import { copyFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// 내려받는 합의 시연본: 한 파일에 시연 화면, 합의 추적표, 결정 필요 목록이 들어 있고
// 추적표의 '화면 n곳'을 누르면 시연 탭에서 그 위치를 표시한다. 네트워크 없이 열린다.
test('합의 시연본 HTML로 추적표와 시연 위치를 함께 본다', async ({ page, context }) => {
  await page.addInitScript(() => {
    const original = window.fetch;
    window.fetch = async (url, init) => {
      if (url !== '/__studio/ai') return original(url, init);
      // 새 등록 흐름의 빠른 초안과 등록 직후 자동 시연은 quick-registration.spec.ts가 검사한다.
      // 여기서는 빈 초안을 돌려주고 자동 시연을 실패시켜 회의 조회에서 이어 간다(기록하지 않는다).
      const { task: shimTask } = JSON.parse(String(init?.body));
      if (shimTask === 'agenda') {
        sessionStorage.setItem('registering', '1');
        return Response.json({ title: '가상 예약 워크숍', summary: '', items: [] });
      }
      if (shimTask !== 'minutes' && sessionStorage.getItem('registering')) {
        sessionStorage.removeItem('registering');
        return new Response(null, { status: 502 });
      }
      const { task } = JSON.parse(String(init?.body));
      const noPlan = { state: '', note: '', refs: [] };
      if (task === 'minutes')
        return Response.json({
          title: '가상 예약 워크숍',
          summary: '회의실 예약을 한 화면에서 끝낸다.',
          tasks: '',
          questions: '',
          points: [
            {
              id: '',
              text: '회의실을 고르면 예약 확정 버튼을 보여 준다.',
              refs: ['S1:2'],
              status: '합의',
              owner: '',
              plan: noPlan,
            },
            {
              id: '',
              text: '취소 마감 시간은 추후 정한다.',
              refs: ['S1:4'],
              status: '미확정',
              owner: '운영팀',
              plan: noPlan,
            },
            {
              id: '',
              text: '예약 현황을 공유했다.',
              refs: ['S1:1'],
              status: '확인·공유',
              owner: '',
              plan: noPlan,
            },
          ],
          teams: [],
        });
      return Response.json({
        summary: '최초',
        accent: '#174399',
        screens: [
          {
            title: '예약',
            items: [
              {
                id: 'room',
                type: 'select',
                label: '회의실',
                value: 'A|B',
                required: false,
                point: '',
              },
              { id: 'go', type: 'button', label: '다음', value: '2', required: false, point: '' },
            ],
          },
          {
            title: '확정',
            items: [
              {
                id: 'confirm',
                type: 'button',
                label: '예약 확정',
                value: '1',
                required: false,
                point: 'R1',
              },
            ],
          },
        ],
      });
    };
  });
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await page.goto('/meetings/new');
  await page
    .getByLabel('회의 내용')
    .fill(
      '10월 1일(목) - 워크샵 1회차 (주제: 예약)\n합의 사항: 회의실을 고르면 예약 확정 버튼을 보여 준다.\n10월 2일(금) - 워크샵 2회차 (주제: 취소)\n취소 마감 시간은 추후 논의'
    );
  await registerWithAI(page);
  // 회차는 근거 줄 위의 회차 제목에서 찾는다.
  await expect(page.locator('#point-R1')).toContainText('1회차');
  await expect(page.locator('#point-R2')).toContainText('2회차');
  await click('프로토타입 생성');
  await click('AI로 시연 생성');
  await expect(page.getByLabel('시연 버전')).toContainText('v1');

  const download = page.waitForEvent('download');
  await click('합의 시연본 다운로드');
  const path = await (await download).path();
  await copyFile(path, path + '.html');
  const file = await context.newPage();
  await context.setOffline(true);
  await file.goto(pathToFileURL(path + '.html').href);
  await expect(file.getByRole('heading', { level: 1 })).toHaveText('가상 예약 워크숍');
  await expect(file.locator('header p')).toContainText(
    '항목 3개 · 합의 1 · 방향만 합의 0 · 미확정 1'
  );

  await file.getByRole('tab', { name: '합의 추적표' }).click();
  const rows = file.locator('tbody tr');
  await expect(rows).toHaveCount(3);
  await expect(file.locator('#row-R1')).toContainText(
    'S1:2 합의 사항: 회의실을 고르면 예약 확정 버튼을 보여 준다.'
  );
  await expect(file.locator('#row-R3')).toContainText('시연 제외');
  await file.getByRole('button', { name: '미확정 1' }).click();
  await expect(rows.filter({ visible: true })).toHaveCount(1);
  await file.getByRole('button', { name: '전체 3' }).click();

  await file.getByRole('tab', { name: '결정 필요 1' }).click();
  await expect(file.getByRole('tabpanel', { name: '결정 필요' })).toContainText(
    '운영팀 · 1건R2 [미확정 · 2회차] 취소 마감 시간은 추후 정한다.'
  );

  // 화면 1곳을 누르면 시연 탭으로 옮겨 두 번째 화면의 예약 확정 버튼을 표시한다.
  await file.getByRole('tab', { name: '합의 추적표' }).click();
  await file.locator('#row-R1').getByRole('button', { name: '화면 1곳' }).click();
  await expect(file.getByRole('tabpanel', { name: '시연 화면' })).toBeVisible();
  // 시연 화면은 추적표 문서와 다른 출처로 떼어 둔다(스크립트만 허용).
  await expect(file.locator('iframe[title="시연"]')).toHaveAttribute('sandbox', 'allow-scripts');
  const demo = file.frameLocator('iframe[title="시연"]');
  await expect(demo.getByRole('button', { name: '예약 확정' })).toBeVisible();
  await expect(demo.getByRole('button', { name: '예약 확정' })).toHaveClass(/viewing/);
  await file.getByRole('button', { name: '화면에서 근거 찾기' }).click();
  await demo.getByRole('button', { name: '예약 확정' }).click();
  await expect(file.locator('#row-R1 details')).toHaveAttribute('open', '');
  await context.setOffline(false);
});
