import type { AskAI } from '../../server/jobs';
import { expect, test, type Page } from './studio-test';

// 창을 닫거나 새로고침해도 AI 작업과 결과가 남는지 확인한다. DB가 없어 결과를 브라우저에 저장하는 환경이다.
const click = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).click();
/** 화면과 상관없이 답하는 가짜 AI. hold가 있으면 풀어 줄 때까지 기다리고, fail이면 그 작업을 실패시킨다. */
function fakeAI() {
  const calls: string[] = [];
  const state = { hold: '', fail: '', label: '조회' };
  const ask: AskAI = async (task, raw, signal) => {
    const input = raw as { existing: { id: string; text: string }[]; partial?: boolean };
    calls.push(task + (input.partial ? '·묶음' : ''));
    const n = calls.length;
    while (state.hold === task || state.hold === String(n)) {
      signal.throwIfAborted();
      await new Promise((done) => setTimeout(done, 30));
    }
    if (state.fail === task || state.fail === String(n)) {
      state.fail = '';
      throw Error('provider');
    }
    if (task === 'agenda')
      return {
        title: '가상 예매',
        summary: '방향',
        items: [{ text: '좌석 조회', status: '합의', scope: '반영' }],
      };
    if (task === 'minutes')
      return {
        title: '가상 예매',
        summary: '상세 요약',
        tasks: '',
        questions: '',
        teams: [],
        points: input.existing.map(({ id, text }) => ({
          id,
          text,
          refs: ['S1:1'],
          status: '합의',
          scope: '반영',
          owner: '',
          conflict: '',
          plan: { state: '', note: '', refs: [] },
        })),
      };
    const html = `<section data-screen="a"><button id="find" data-point="R1" data-go="a">${state.label}</button></section>`;
    return task === 'layout'
      ? { summary: '시연', css: '', html }
      : {
          summary: '시연',
          accent: '#174399',
          screens: [
            {
              title: '예매',
              items: [
                {
                  id: 'find',
                  type: 'button',
                  label: state.label,
                  value: '1',
                  required: false,
                  point: 'R1',
                },
              ],
            },
          ],
        };
  };
  return { ask, calls, state };
}
async function askDraft(p: Page, notes = '좌석 조회') {
  await p.goto('/meetings/new');
  await p.getByLabel('회의 내용').fill(notes);
  await click(p, 'AI로 정리하기');
}
const review = (p: Page) => p.getByRole('dialog', { name: '이렇게 정리할까요?' });
const openFromList = async (p: Page) => {
  await p.goto('/meetings');
  await p.getByRole('row').filter({ hasText: '가상 예매' }).getByText('가상 예매').click();
};

test('초안을 만드는 중에 새로고침해도 초안과 고치던 안건이 남고, 확인하기 전에는 분석하지 않는다', async ({
  page: p,
  studio,
}) => {
  const ai = fakeAI();
  studio.ask = ai.ask;
  ai.state.hold = 'agenda';
  await askDraft(p);
  await expect(p.getByRole('list', { name: '진행 단계' })).toContainText('초안 만들기 1/1');
  await p.reload();
  await expect(p.getByRole('list', { name: '진행 단계' })).toContainText('초안 만들기 1/1');
  await expect(p.getByRole('button', { name: 'AI로 정리하기' })).toBeDisabled();
  ai.state.hold = '';
  await expect(review(p)).toBeVisible();
  await review(p).getByLabel('안건 1', { exact: true }).fill('등급별 좌석 조회');
  await p.reload();
  await expect(review(p).getByLabel('안건 1', { exact: true })).toHaveValue('등급별 좌석 조회');
  expect(ai.calls).toEqual(['agenda']);
  await click(p, '확인하고 시연 만들기');
  await expect(p).toHaveURL(/studio$/);
  await p.locator('button.back').click();
  await expect(p.locator('#point-R1')).toContainText('등급별 좌석 조회');
});

test('분석 중 탭을 닫아도 서버가 시연까지 만들고, 다시 열면 한 번만 저장한다', async ({
  page: p,
  context,
  studio,
}) => {
  const ai = fakeAI();
  studio.ask = ai.ask;
  await askDraft(p);
  ai.state.hold = 'minutes';
  await click(p, '확인하고 시연 만들기');
  await expect(review(p).getByRole('list')).toContainText('상세 분석 1/1');
  const next = await context.newPage();
  await p.close();
  ai.state.hold = '';
  await expect
    .poll(() => ai.calls)
    .toEqual(['agenda', 'minutes', expect.stringMatching(/design|layout/)]);
  await openFromList(next);
  await expect(next.locator('#point-R1')).toContainText('근거 1줄');
  await expect(next.getByRole('region', { name: '상세 분석 상태' })).toHaveCount(0);
  const other = await context.newPage();
  await openFromList(other);
  await other.reload();
  await expect(other.getByRole('button', { name: '시연 열기' })).toBeVisible();
  await next.goto(next.url() + '/studio');
  await expect(next.getByLabel('시연 버전')).toContainText('v1 · 최신');
  expect(ai.calls).toHaveLength(3);
});

test('분석하는 사이 다른 창에서 고친 안건을 덮지 않고, 확인한 뒤 새 내용으로 다시 분석한다', async ({
  page: p,
  context,
  studio,
}) => {
  const ai = fakeAI();
  studio.ask = ai.ask;
  await askDraft(p);
  ai.state.fail = 'minutes';
  await click(p, '확인하고 시연 만들기');
  await click(p, '회의 조회로 이동');
  ai.state.hold = 'minutes';
  const panel = p.getByRole('region', { name: '상세 분석 상태' });
  await click(p, '상세 분석 이어서 하기');
  await expect(panel.getByRole('list')).toContainText('진행 중');
  const other = await context.newPage();
  await other.goto(p.url());
  await click(other, '내용 수정');
  await other.locator('.tools textarea').first().fill('다른 창에서 고친 조회');
  await click(other, '수정 저장');
  await expect(other.locator('#point-R1')).toContainText('다른 창에서 고친 조회');
  ai.state.hold = '';
  await expect(panel.getByRole('alert')).toContainText('다른 창에서 회의 내용이 바뀌었습니다');
  await p.reload();
  await expect(p.locator('#point-R1')).toContainText('다른 창에서 고친 조회');
  const used = ai.calls.length;
  await click(p, '상세 분석 이어서 하기');
  await expect(p.locator('#point-R1')).toContainText('근거 1줄');
  await expect(p.locator('#point-R1')).toContainText('다른 창에서 고친 조회');
  expect(ai.calls.length).toBeGreaterThan(used);
});

test('자료를 덧붙이다 실패하고 새로고침해도 자료를 다시 붙이지 않고 끝난 묶음부터 잇는다', async ({
  page: p,
  studio,
}) => {
  const ai = fakeAI();
  studio.ask = ai.ask;
  await p.goto('/meetings/refund');
  await click(p, '자료 덧붙이기');
  const dialog = p.getByRole('dialog');
  await dialog.getByLabel('내용', { exact: true }).fill(('가'.repeat(9000) + '\n').repeat(26));
  ai.state.fail = '3';
  await dialog.locator('.tools.end button').last().click();
  await expect(dialog.getByRole('alert')).toContainText('자료는 추가하지 않았습니다');
  expect(ai.calls).toEqual(['minutes·묶음', 'minutes·묶음', 'minutes·묶음']);
  await p.reload();
  const panel = p.getByRole('region', { name: '상세 분석 상태' });
  await expect(panel).toContainText('덧붙이던 자료 1개는 아직 회의에 없습니다');
  await expect(panel).toContainText(/멈췄습니다 · \d\/3/);
  await click(p, '자료 덧붙이기 이어서 하기');
  const sources = p.getByRole('complementary', { name: '원본 및 참고 자료' });
  await expect(sources).toContainText('2차');
  // 답을 받은 두 묶음은 다시 묻지 않는다: 실패까지 3 + 남은 묶음 1 + 합치기 1
  expect(ai.calls).toHaveLength(5);
});

test('시연 수정 중 새로고침해도 새 버전이 저장되고, 멈춘 수정은 요청을 다시 쓰지 않고 잇는다', async ({
  page: p,
  studio,
}) => {
  const ai = fakeAI();
  studio.ask = ai.ask;
  await p.goto('/meetings/refund/studio');
  ai.state.hold = 'design';
  const layout = () => p.getByRole('checkbox', { name: '자유 레이아웃으로 생성' });
  await p.getByRole('textbox', { name: '수정 요청' }).fill('검색 조건 추가');
  await click(p, '수정사항 반영');
  await layout().uncheck();
  await click(p, 'AI로 수정사항 반영');
  await expect(p.getByRole('dialog').getByRole('list')).toContainText('v1 기준 · 요청 1건');
  await p.reload();
  const status = p.getByRole('region', { name: 'AI 작업 상태' });
  await expect(status.getByRole('list')).toContainText('v1 기준 · 요청 1건');
  ai.state.hold = '';
  await expect(p.getByLabel('시연 버전')).toContainText('v2 · 최신');
  // 어느 변경이 이 요청의 결과인지 알 수 없으므로 확인됐다고 하지 않고 다시 요청할 수 있게 한다.
  const result = p.getByRole('region', { name: '수정 결과' });
  await expect(result.getByRole('listitem')).toContainText('비교 불가 · 동작 미확인');
  await expect(result.getByRole('button', { name: '요청에 다시 넣기' })).toBeVisible();

  ai.state.fail = 'design';
  ai.state.label = '검색';
  await p.getByRole('textbox', { name: '수정 요청' }).fill('버튼 이름을 검색으로');
  await click(p, '수정사항 반영');
  await layout().uncheck();
  await click(p, 'AI로 수정사항 반영');
  await expect(p.getByRole('dialog').getByRole('alert')).toContainText('이전 버전은 유지됩니다');
  await p.reload();
  await expect(status.getByRole('alert')).toContainText('시연 만들기 작업이 멈췄습니다');
  await click(p, '시연 만들기 이어서 하기');
  await expect(p.getByLabel('시연 버전')).toContainText('v3 · 최신');
  await expect(result.getByRole('listitem')).toContainText('버튼 이름을 검색으로');
});

test('위치 없는 요청은 다른 변경의 결과로 보이지 않고 다음 요청에 남는다', async ({
  page: p,
  studio,
}) => {
  const ai = fakeAI();
  studio.ask = ai.ask;
  await p.goto('/meetings/refund/studio');
  const reflect = async (text: string) => {
    await p.getByRole('textbox', { name: '수정 요청' }).fill(text);
    await click(p, '수정사항 반영');
    await click(p, 'AI로 수정사항 반영');
  };
  await reflect('첫 화면');
  await expect(p.getByLabel('시연 버전')).toContainText('v2');
  ai.state.label = '새 조회';
  await reflect('좌석 검색 조건 추가');
  const result = p.getByRole('region', { name: '수정 결과' });
  await expect(result).toContainText('v2 → v3 · 요청 1건');
  await expect(result).toContainText('비교 불가 1건');
  await expect(result).not.toContainText('차이 확인 1건');
  await expect(result.getByText('요청과 연결되지 않은 변경 1곳')).toBeVisible();
  await expect(p.getByRole('textbox', { name: '수정 요청' })).toHaveValue('좌석 검색 조건 추가');
});

test('DB 없는 서버가 다시 시작되면 저장한 초안은 남고 처음부터 분석할 수 있다', async ({
  page: p,
  studio,
}) => {
  const ai = fakeAI();
  studio.ask = ai.ask;
  await askDraft(p);
  ai.state.hold = 'minutes';
  await click(p, '확인하고 시연 만들기');
  await expect(review(p).getByRole('list')).toContainText('상세 분석 1/1');
  await expect(review(p)).toContainText('서버를 끄면 사라집니다');
  await studio.restart();
  ai.state.hold = '';
  await openFromList(p);
  const panel = p.getByRole('region', { name: '상세 분석 상태' });
  await expect(panel).toContainText('상세 분석을 마치지 않음');
  await click(p, '상세 분석 이어서 하기');
  await expect(p.locator('#point-R1')).toContainText('근거 1줄');
});

test('두 회의를 함께 분석하고 하나를 취소해도 다른 하나는 끝난다', async ({
  page: a,
  context,
  studio,
}) => {
  const ai = fakeAI();
  studio.ask = ai.ask;
  ai.state.hold = 'minutes';
  await a.goto('/meetings/refund');
  await click(a, '상세 분석 실행');
  const b = await context.newPage();
  await b.goto('/meetings/signup');
  await click(b, '상세 분석 실행');
  await expect.poll(() => ai.calls).toEqual(['minutes', 'minutes']);
  await expect(b.getByText(/먼저 접수한 AI 요청/)).toHaveCount(0);
  await click(b, '분석 취소');
  await expect(b.getByRole('button', { name: '상세 분석 이어서 하기' })).toBeVisible();
  ai.state.hold = '';
  await expect(a.locator('#point-R1')).toContainText('근거 1줄');
  expect(ai.calls).toEqual(['minutes', 'minutes']);
});
