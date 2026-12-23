import { expect, test, type Page } from './studio-test';
import { openMore } from './registration';

// 가상 환불 회의를 등록하고 가상 AI 응답으로 v1 시연을 만든다.
// 두 번째 요청은 이전 설계에서 승인 버튼 문구만 고치고(같은 화면이면 새 버전을 만들지 않는다), 세 번째 요청은 없는 요구사항 키를 쓴다.
async function startRefundMeeting(page: Page) {
  const click = (name: string | RegExp) =>
    page.getByRole('button', { name, exact: typeof name === 'string' }).click();
  await page.addInitScript(() => {
    const original = window.fetch;
    window.fetch = async (url, init) => {
      if (url !== '/__studio/ai') return original(url, init);
      const body = String(init?.body);
      const requests = JSON.parse(sessionStorage.getItem('requests') ?? '[]') as string[];
      requests.push(body);
      sessionStorage.setItem('requests', JSON.stringify(requests));
      const { input } = JSON.parse(body);
      const points: { id: string; text: string }[] = input.meeting.points;
      const keyed = (id: string) => /^R\d+$/.test(id);
      // AI가 받은 요구사항 식별 방식(고정 키 또는 순번)을 그대로 돌려준다.
      const ref = (text: string) => {
        const i = points.findIndex((p) => p.text === text);
        if (i < 0) return keyed(points[0]!.id) ? '' : 0;
        return keyed(points[i]!.id) ? points[i]!.id : i + 1;
      };
      const screens = (point: (text: string) => string | number) => [
        {
          title: '환불 승인',
          items: [
            {
              id: 'pick',
              type: 'check',
              label: '30,000원',
              value: '30000',
              required: false,
              point: point('선택한 건 일괄 승인'),
            },
            {
              id: 'sum',
              type: 'output',
              label: '합계 {{total}}',
              value: '',
              required: false,
              point: point('승인 창 합계 표시'),
            },
            {
              id: 'approve',
              type: 'button',
              label: '일괄 승인',
              value: '1',
              required: false,
              point: point('선택한 건 일괄 승인'),
            },
          ],
        },
      ];
      if (requests.length === 1)
        return Response.json({ summary: '최초', accent: '#174399', screens: screens(ref) });
      if (requests.length === 2) {
        // 기존 화면을 유지하라는 지시대로 이전 설계에서 승인 버튼 문구만 고친다. 사라진 요구사항 연결만 비운다.
        const base = input.base.design;
        return Response.json({
          ...base,
          summary: '기존 화면 유지',
          screens: base.screens.map(
            (s: { items: { id: string; label: string; point: string | number }[] }) => ({
              ...s,
              items: s.items.map((item) => ({
                ...item,
                label: item.id === 'approve' ? '선택 건 승인' : item.label,
                point:
                  typeof item.point === 'string' && !points.some((p) => p.id === item.point)
                    ? ''
                    : item.point,
              })),
            })
          ),
        });
      }
      return Response.json({
        summary: '없는 요구사항',
        accent: '#174399',
        screens: screens(() => 'R9'),
      });
    };
  });
  const request = (index: number) =>
    page.evaluate((i) => JSON.parse(sessionStorage.getItem('requests')!)[i] as string, index);
  const row = (key: string) => page.getByRole('group', { name: new RegExp('^' + key + ' ') });

  await page.goto('/meetings/new');
  await page.getByLabel('회의 내용').fill('선택한 건 일괄 승인\n승인 창 합계 표시');
  await openMore(page);
  await page.getByLabel('회의 제목').fill('가상 환불 합계 확인');
  await click('AI 없이 등록');
  await click('프로토타입 생성');
  await click('AI로 시연 생성');
  const stateOf = (key: string) => page.getByRole('combobox', { name: key + ' 확인 상태' });
  // 상태 칩에서 상태를 고른다. note를 주면 메모를 적어 저장한다.
  const mark = async (key: string, state: string, note?: string) => {
    await stateOf(key).click();
    await page.getByRole('option', { name: state, exact: true }).click();
    if (note !== undefined) {
      await page.getByLabel(key + ' 메모').fill(note);
      await row(key)
        .getByRole('button', { name: state + ' 저장' })
        .click();
    }
    await expect(stateOf(key)).toContainText(state);
  };
  return { click, request, row, mark, stateOf };
}

test('요구사항 순서가 바뀌어도 확인표 연결과 버전별 확인 상태가 유지된다', async ({ page }) => {
  const { click, request, row, mark, stateOf } = await startRefundMeeting(page);
  await expect(row('R1')).toContainText('화면 2곳');
  // 기본 화면 시연에서도 요구사항을 누르면 그 위치를 표시하고, 원래 화면으로 돌아오면 지운다.
  await row('R2').locator('.check-title').click();
  await expect(page.getByRole('status', { name: '보는 중인 요구사항' })).toContainText('R2');
  await expect(page.frameLocator('iframe').locator('.viewing')).toHaveCount(1);
  await page.getByRole('button', { name: '원래 화면으로' }).click();
  await expect(page.frameLocator('iframe').locator('.viewing')).toHaveCount(0);
  await row('R1').getByRole('button', { name: 'R1 자세히' }).click();
  await expect(row('R1').getByRole('button', { name: '일괄 승인', exact: true })).toBeVisible();
  await row('R2').getByRole('button', { name: 'R2 자세히' }).click();
  await expect(
    row('R2').getByRole('button', { name: '합계 {{total}}', exact: true })
  ).toBeVisible();
  await mark('R1', '빠짐');
  // '다르게 됨'은 무엇이 다른지 적기 전에는 저장할 수 없다.
  await stateOf('R2').click();
  await page.getByRole('option', { name: '다르게 됨', exact: true }).click();
  await expect(row('R2').getByRole('button', { name: '다르게 됨 저장' })).toBeDisabled();
  await expect(stateOf('R2')).toContainText('확인 전');
  await page.getByLabel('R2 메모').fill('합계가 승인 창에만 나옴 → 고를 때 바로 보여야 함');
  await row('R2').getByRole('button', { name: '다르게 됨 저장' }).click();
  await expect(stateOf('R2')).toContainText('다르게 됨');
  await expect(row('R2')).toContainText('합계가 승인 창에만 나옴 → 고를 때 바로 보여야 함');

  // 1차 시연 회의 뒤: 첫 요구사항을 지우고 새 요구사항을 추가해 순번이 한 칸씩 바뀐다.
  await page.goBack();
  await click('내용 수정');
  await click('요구사항 1 삭제');
  await click('항목 추가');
  await page.getByRole('textbox', { name: '요구사항 2', exact: true }).fill('선택 즉시 합계 표시');
  await click('수정 저장');
  await click('변경사항 반영');
  await click('AI로 수정사항 반영');

  await expect(page.getByLabel('시연 버전')).toContainText('v2');
  await expect(row('R2')).toContainText('승인 창 합계 표시');
  await row('R2').getByRole('button', { name: 'R2 자세히' }).click();
  await expect(
    row('R2').getByRole('button', { name: '합계 {{total}}', exact: true })
  ).toBeVisible();
  await expect(row('R3')).toContainText('선택 즉시 합계 표시');
  await expect(row('R3')).toContainText('연결된 화면 없음');
  await expect(row('R2')).toContainText('v1 · 다르게 됨');
  await expect(stateOf('R2')).toContainText('확인 전');
  await expect(row('R1')).toHaveCount(0);

  // 확인표에서 반영이 안 된 요구사항은 다음 수정 요청에 함께 보낸다. 지운 요구사항은 보내지 않는다.
  const second = JSON.parse(await request(1)).input;
  expect(second.checklist).toEqual([
    {
      id: 'R2',
      text: '승인 창 합계 표시',
      state: '다르게 됨',
      note: '합계가 승인 창에만 나옴 → 고를 때 바로 보여야 함',
    },
  ]);
  // v2에서는 이전 버전의 메모를 보고 다시 확인한다(위에서 펼친 상태).
  await expect(row('R2')).toContainText(
    'v1에서 다르게 됨: 합계가 승인 창에만 나옴 → 고를 때 바로 보여야 함'
  );

  // 목록에 없는 요구사항 키로 연결한 응답은 거부하고 이전 버전을 유지한다.
  await click('수정사항 반영');
  await click('AI로 수정사항 반영');
  await expect(page.getByRole('alert')).toContainText('R9');
  await click('취소');
  await expect(page.getByLabel('시연 버전')).toContainText('v2');

  await page.reload();
  await expect(stateOf('R2')).toContainText('확인 전');
  await page.getByLabel('시연 버전').click();
  await page.getByRole('option', { name: 'v1', exact: true }).click();
  await expect(stateOf('R2')).toContainText('다르게 됨');
  await expect(stateOf('R1')).toContainText('빠짐');
});

test('마지막 요구사항을 지우고 추가해도 지운 키를 다시 쓰지 않고 확인표 항목은 골라서 보낸다', async ({
  page,
}) => {
  const { click, request, row, mark, stateOf } = await startRefundMeeting(page);
  await mark('R1', '빠짐');
  await mark('R2', '다르게 됨', '합계가 승인 창에만 나옴 → 고를 때 바로 보여야 함');

  await page.goBack();
  await click('내용 수정');
  await click('요구사항 2 삭제');
  await click('항목 추가');
  await click('항목 추가');
  await page.getByRole('textbox', { name: '요구사항 2', exact: true }).fill('선택 즉시 합계 표시');
  await page.getByRole('textbox', { name: '요구사항 3', exact: true }).fill('승인 후 알림');
  await expect(page.getByRole('textbox', { name: '요구사항 2', exact: true })).toHaveValue(
    '선택 즉시 합계 표시'
  );
  await click('수정 저장');
  await click('변경사항 반영');
  // 지운 R2의 '다르게 됨'은 보이지 않고, 남은 R1의 '빠짐'만 기본 포함된다. 개발자가 해제하면 빼고 보낸다.
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('R1 선택한 건 일괄 승인 · 빠짐')).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: /수정 요청에 포함/ })).toHaveCount(1);
  await dialog.getByRole('checkbox', { name: 'R1 수정 요청에 포함' }).uncheck();
  await click('AI로 수정사항 반영');

  await expect(page.getByLabel('시연 버전')).toContainText('v2');
  await expect(row('R3')).toContainText('선택 즉시 합계 표시');
  await expect(row('R2')).toHaveCount(0);
  await expect(stateOf('R3')).toContainText('확인 전');
  const second = JSON.parse(await request(1)).input;
  expect(second.meeting.points).toEqual([
    { id: 'R1', text: '선택한 건 일괄 승인' },
    { id: 'R3', text: '선택 즉시 합계 표시' },
    { id: 'R4', text: '승인 후 알림' },
  ]);
  expect(second.checklist).toEqual([]);
});

test('반영됨으로 표시한 요구사항은 수정 요청 창과 AI 요청에 넣지 않는다', async ({ page }) => {
  const { click, request, mark } = await startRefundMeeting(page);
  await mark('R1', '반영됨');
  await mark('R2', '빠짐', '');
  await click('수정사항 반영');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('checkbox', { name: /수정 요청에 포함/ })).toHaveCount(1);
  await expect(dialog.getByRole('checkbox', { name: 'R2 수정 요청에 포함' })).toBeChecked();
  await click('AI로 수정사항 반영');
  await expect(page.getByLabel('시연 버전')).toContainText('v2');
  expect(JSON.parse(await request(1)).input.checklist).toEqual([
    { id: 'R2', text: '승인 창 합계 표시', state: '빠짐', note: '' },
  ]);
});

test('확인표 요약과 확인 안 한 것만 보기, 상태를 바꿀 때 메모 처리', async ({ page }) => {
  const { row, mark, stateOf } = await startRefundMeeting(page);
  const summary = page.getByRole('region', { name: '요구사항 확인표' }).getByRole('status');
  await expect(summary).toHaveText('확인 0/2');
  await mark('R1', '빠짐', '승인 버튼이 없음');
  await expect(summary).toHaveText('확인 1/2 · 빠짐 1');

  // 빠짐에서 다르게 됨으로 바꾸면 이전 메모를 채운 칸이 열리고, 저장해야 상태가 바뀐다.
  await stateOf('R1').click();
  await page.getByRole('option', { name: '다르게 됨', exact: true }).click();
  await expect(page.getByLabel('R1 메모')).toHaveValue('승인 버튼이 없음');
  await expect(stateOf('R1')).toContainText('빠짐');
  await page.getByLabel('R1 메모').fill('승인 버튼이 목록 아래에 있음 → 합계 옆에 있어야 함');
  await row('R1').getByRole('button', { name: '다르게 됨 저장' }).click();
  await expect(stateOf('R1')).toContainText('다르게 됨');
  await expect(summary).toHaveText('확인 1/2 · 다르게 됨 1');

  // 반영됨으로 바꾸면 메모를 지운다.
  await mark('R1', '반영됨');
  await expect(row('R1')).not.toContainText('합계 옆에 있어야 함');
  await expect(summary).toHaveText('확인 1/2');

  await page.getByRole('checkbox', { name: '확인 안 한 것만 보기' }).check();
  await expect(row('R1')).toHaveCount(0);
  await expect(row('R2')).toBeVisible();
  await page.reload();
  await expect(stateOf('R1')).toContainText('반영됨');
  await expect(row('R1')).not.toContainText('합계 옆에 있어야 함');
});
