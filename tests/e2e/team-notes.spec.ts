import { expect, test } from '@playwright/test';
import { openMore, registerWithAI } from './registration';

// 가상 환불 회의: 회의록과 합의서를 함께 등록하고 참석 팀을 적는다.
// 정리는 팀별 칸과 원문 근거 줄, 합의 추적표로 나온다. 합의·방향만 합의가 아닌 항목은 시연에서 빠진다.
test('자료 종류와 참석 팀으로 팀별 정리, 근거, 합의 판정을 보여 주고 다음 회의 자료를 덧붙인다', async ({
  page,
}) => {
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await page.addInitScript(() => {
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
      const requests = JSON.parse(sessionStorage.getItem('requests') ?? '[]') as string[];
      requests.push(body);
      sessionStorage.setItem('requests', JSON.stringify(requests));
      const { task, input } = JSON.parse(body);
      const noPlan = { state: '', note: '', refs: [] };
      if (task === 'minutes' && !input.existing.length)
        return Response.json({
          title: '환불 합계',
          summary: '선택한 환불을 한 번에 승인한다.',
          tasks: '',
          questions: '합계 표시 시점',
          points: [
            {
              id: '',
              text: '선택한 건 일괄 승인',
              refs: ['S2:1'],
              status: '합의',
              owner: '',
              plan: noPlan,
            },
            {
              id: '',
              text: '고를 때 합계 표시',
              refs: ['S1:1'],
              status: '요청 기록',
              owner: '운영팀·개발팀',
              plan: noPlan,
            },
            // 원문에 없는 줄만 근거로 든 합의는 앱이 미확정으로 낮춘다.
            {
              id: '',
              text: '승인 후 알림',
              refs: ['S9:1'],
              status: '합의',
              owner: '마케팅팀',
              plan: noPlan,
            },
          ],
          teams: [
            { team: '운영팀', items: [{ text: '고를 때 합계를 보고 싶음', refs: ['S1:1'] }] },
            { team: '마케팅팀', items: [{ text: '알림 요청', refs: ['S1:3'] }] },
          ],
        });
      if (task === 'minutes')
        return Response.json({
          title: '환불 합계',
          summary: '승인 사유도 받는다.',
          tasks: '',
          questions: '',
          points: [
            {
              id: 'R1',
              text: '선택한 건 일괄 승인',
              refs: ['S2:1'],
              status: '합의',
              owner: '',
              plan: noPlan,
            },
            {
              id: 'R2',
              text: '고를 때 합계 표시',
              refs: ['S1:1'],
              status: '요청 기록',
              owner: '',
              plan: noPlan,
            },
            {
              id: '',
              text: '승인 사유 입력',
              refs: ['S3:1', 'S4:1'],
              status: '합의',
              owner: '',
              plan: noPlan,
            },
          ],
          teams: [{ team: '운영팀', items: [{ text: '승인 사유 입력', refs: ['S3:1'] }] }],
        });
      const point = input.meeting.points[0].id;
      return Response.json({
        summary: '최초',
        accent: '#174399',
        screens: [
          {
            title: '환불',
            items: [
              {
                id: 'approve',
                type: 'button',
                label: '일괄 승인',
                value: '1',
                required: false,
                point,
              },
            ],
          },
        ],
      });
    };
  });
  const request = async (i: number) =>
    JSON.parse(
      await page.evaluate((n) => JSON.parse(sessionStorage.getItem('requests')!)[n] as string, i)
    ).input;

  await page.goto('/meetings/new');
  await page
    .getByLabel('회의 내용')
    .fill(
      '운영팀 김가상: 고를 때 합계를 보고 싶어요.\n개발팀 박가상: 승인 창에서 보여 줄게요.\n마케팅팀 이가상: 알림도 주세요.'
    );
  await page.locator('[type=file]').setInputFiles({
    name: '환불 합의서.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('1. 선택한 건을 한 번에 승인한다.'),
  });
  await expect(page.getByRole('combobox', { name: '환불 합의서.txt 자료 종류' })).toContainText(
    '합의서'
  );
  await openMore(page);
  await page.getByLabel('참석 팀 (선택)').fill('운영팀: 김가상\n개발팀: 박가상');
  await registerWithAI(page);

  const first = await request(0);
  expect(first.sources).toContain('S1 · 회의록 · 1차 · 회의 내용');
  expect(first.sources).toContain('S1:1 운영팀 김가상: 고를 때 합계를 보고 싶어요.');
  expect(first.sources).toContain('S2 · 합의서 · 1차 · 환불 합의서.txt');
  expect(first.teams).toEqual([
    { name: '운영팀', people: ['김가상'] },
    { name: '개발팀', people: ['박가상'] },
  ]);

  const team = (name: string) => page.getByRole('region', { name, exact: true });
  await expect(team('운영팀')).toContainText('고를 때 합계를 보고 싶음');
  await expect(team('운영팀')).toContainText('S1:1 운영팀 김가상: 고를 때 합계를 보고 싶어요.');
  await expect(team('개발팀')).toContainText('정리된 내용 없음');
  await expect(team('팀 확인 필요')).toContainText('마케팅팀 · 알림 요청');
  const requirement = (key: string) => page.locator('#point-' + key);
  await expect(requirement('R1')).toContainText('S2:1 1. 선택한 건을 한 번에 승인한다.');
  await expect(requirement('R1')).toContainText('합의서 확인');
  await expect(requirement('R1').locator('[data-status]')).toHaveText('합의');
  await expect(requirement('R2').locator('[data-status]')).toHaveText('요청 기록');
  await expect(requirement('R2')).toContainText('시연 제외');
  await expect(requirement('R2')).toContainText('운영팀·개발팀');
  await expect(requirement('R3').locator('[data-status]')).toHaveText('미확정');
  await expect(requirement('R3')).toContainText('근거 확인 안 됨');
  await expect(requirement('R3')).toContainText('팀 확인 필요');
  // 상태별로 거르고, 결정 필요 항목은 다음 담당별로 묶는다.
  await click('요청 기록 1');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await click('결정 필요 1');
  await expect(page.getByRole('region', { name: '팀 확인 필요 결정 필요' })).toContainText(
    'R3 [미확정] 승인 후 알림'
  );
  await click('전체 3');
  const sources = page.getByRole('complementary', { name: '원본 및 참고 자료' });
  await expect(sources).toContainText('S2 · 합의서 · 1차');

  // 합의가 아닌 항목은 시연 요청에서 빠진다.
  await click('프로토타입 생성');
  await expect(page.getByRole('dialog')).toContainText(
    '개발 범위 밖이거나 확인이 필요한 2개는 시연에서 뺍니다'
  );
  await click('AI로 시연 생성');
  await expect(page.getByLabel('시연 버전')).toContainText('v1');
  expect((await request(1)).meeting.points.map((p: { id: string }) => p.id)).toEqual(['R1']);
  await expect(page.getByRole('tab', { name: /확인표 1/ })).toBeVisible();
  await expect(page.getByRole('group', { name: /^R1 / })).toBeVisible();
  await expect(page.getByRole('group', { name: /^R2 / })).toHaveCount(0);

  // 개발자가 요청 기록 항목을 시연에 포함한다.
  await page.goBack();
  await click('내용 수정');
  await page.getByRole('checkbox', { name: '요구사항 2 시연에 포함' }).check();
  await click('수정 저장');
  await expect(requirement('R2')).not.toContainText('시연 제외');

  // 1차 시연 회의록을 2차 자료로 덧붙이고 다시 정리한다. 같은 요구사항은 같은 키를 유지한다.
  await click('자료 덧붙이기');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('회의 차수')).toHaveValue('2');
  await dialog
    .getByLabel('내용', { exact: true })
    .fill('운영팀 김가상: 승인할 때 사유도 적고 싶어요.');
  // 파일 이름으로는 합의서인지 알 수 없으므로 사용자가 종류를 고른다. 이 파일의 줄이 합의 근거가 된다.
  await dialog.locator('[type=file]').setInputFiles({
    name: '2차 정리본.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('5. 일괄 승인 창에서 공통 승인 사유를 입력한다.'),
  });
  const fileKind = dialog.getByRole('combobox', { name: '2차 정리본.txt 자료 종류' });
  await expect(fileKind).toContainText('기타');
  await fileKind.click();
  await page.getByRole('option', { name: '합의서', exact: true }).click();
  await expect(fileKind).toContainText('합의서');
  await dialog.getByRole('button', { name: '덧붙이기' }).click();
  await expect(dialog).toHaveCount(0);
  const again = await request(2);
  expect(again.existing.map((p: { id: string }) => p.id)).toEqual(['R1', 'R2', 'R3']);
  expect(again.sources).toContain('S3 · 회의록 · 2차');
  expect(again.sources).toContain('S4 · 합의서 · 2차 · 2차 정리본.txt');
  await expect(requirement('R2')).toContainText('고를 때 합계 표시');
  // 다시 정리해도 개발자가 넣은 항목은 같은 키로 남아 있으면 포함을 유지한다.
  await expect(requirement('R2')).not.toContainText('시연 제외');
  await expect(requirement('R4')).toContainText('승인 사유 입력');
  await expect(requirement('R4')).toContainText('합의서 확인');
  await expect(requirement('R4')).toContainText(
    'S4:1 5. 일괄 승인 창에서 공통 승인 사유를 입력한다.'
  );
  await expect(requirement('R3')).toContainText('상세 분석에서 누락');
  await expect(requirement('R3')).toContainText('시연 제외');
  await expect(sources).toContainText('S3 · 회의록 · 2차');
  await expect(sources).toContainText('S4 · 합의서 · 2차');
  // 자료마다 넣은 날을 남긴다(회의일이 아니라 추가한 날).
  const added = new Date().toLocaleDateString('sv-SE') + ' 추가';
  await expect(sources.getByText(added)).toHaveCount(4);
  await expect(page.getByRole('button', { name: '변경사항 반영' })).toBeVisible();
  await page.reload();
  await expect(requirement('R4')).toContainText(
    'S3:1 운영팀 김가상: 승인할 때 사유도 적고 싶어요.'
  );
  // 다음 수정 요청에는 합의한 R1·R4와 직접 넣은 R2가 들어간다.
  await click('변경사항 반영');
  await expect(page.getByRole('dialog')).toContainText('요구사항 3개');
  await expect(page.getByRole('dialog')).toContainText('R2고를 때 합계 표시');
  await expect(page.getByRole('dialog')).toContainText('1개는 시연에서 뺍니다');
});

test('자료 덧붙이기에서 AI 정리가 실패하면 자료를 저장하지 않는다', async ({ page }) => {
  await page.addInitScript(() => {
    const original = window.fetch;
    window.fetch = async (url, init) =>
      url === '/__studio/ai'
        ? Response.json({ error: 'Codex 실행 실패' }, { status: 500 })
        : original(url, init);
  });
  await page.goto('/meetings/new');
  await page.getByLabel('회의 내용').fill('운영팀 김가상: 고를 때 합계를 보고 싶어요.');
  await page.getByRole('button', { name: 'AI 없이 등록', exact: true }).click();
  const sources = page.getByRole('complementary', { name: '원본 및 참고 자료' });
  await expect(sources).toContainText('S1 · 회의록 · 1차');

  await page.getByRole('button', { name: '자료 덧붙이기', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('내용', { exact: true }).fill('운영팀 김가상: 사유도 적고 싶어요.');
  await dialog.getByRole('button', { name: '덧붙이기' }).click();
  await expect(dialog.getByRole('alert')).toContainText('자료는 추가하지 않았습니다');
  await dialog.getByRole('button', { name: '취소' }).click();
  await page.reload();
  await expect(sources).toContainText('S1 · 회의록 · 1차');
  await expect(sources).not.toContainText('2차');
});
