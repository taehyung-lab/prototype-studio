import { expect, test, type Page } from './studio-test';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';

// 등록 초안 확인부터 상세 분석 재개, 수정 결과 비교까지 가상 자료로 확인한다. AI와 노션 응답은 모두 가짜다.
const click = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).click();
const set = (p: Page, key: string, value: string) =>
  p.evaluate(([k, v]) => sessionStorage.setItem(k!, v!), [key, value]);
type Sent = { task: string; input: Record<string, unknown> };
const sent = (p: Page) =>
  p.evaluate(() => JSON.parse(sessionStorage.getItem('sent') ?? '[]') as Sent[]);
const long = (n: number) =>
  '예매 담당자가 공연과 회차를 고른 뒤 좌석 등급마다 남은 수량을 확인하고 ' +
  n +
  '번째 조건으로 다시 조회한다';

/**
 * minutes: 'fail'이면 상세 분석이 실패하고 'hold'면 풀어 줄 때까지 기다린다.
 * demo: 'hold'면 시연 응답을 기다린다. labels는 시연의 버튼 문구이고, summary만 바꾸면 화면은 그대로다.
 */
async function fakeServer(page: Page) {
  await page.addInitScript(
    (texts) => {
      const original = window.fetch;
      const store = (key: string) => sessionStorage.getItem(key);
      window.fetch = async (url, init) => {
        if (url === '/__studio/notion')
          return Response.json({ body: '노션 회의록 본문', links: [], excluded: ['5. 1차 시연'] });
        if (url !== '/__studio/ai') return original(url, init);
        const { task, input } = JSON.parse(String(init?.body));
        sessionStorage.setItem(
          'sent',
          JSON.stringify([...JSON.parse(store('sent') ?? '[]'), { task, input }])
        );
        if (task === 'agenda')
          return Response.json({
            title: '가상 예매',
            summary: 'AI가 쓴 방향',
            items: (store('long') ? texts : ['좌석 조회', '예매 등록', '정산 내역']).map(
              (text) => ({
                text,
                status: '방향만 합의',
                scope: '반영',
              })
            ),
          });
        if (task === 'minutes') {
          while (store('minutes') === 'hold') {
            if (init?.signal?.aborted) throw new DOMException('취소', 'AbortError');
            await new Promise((done) => setTimeout(done, 50));
          }
          if (store('minutes') === 'fail')
            return Response.json({ code: 'provider' }, { status: 502 });
          const point = (id: string, text: string, line: number) => ({
            id,
            text,
            refs: ['S1:' + line],
            status: '합의',
            scope: '반영',
            owner: '',
            conflict: '',
            plan: { state: '', note: '', refs: [] },
          });
          return Response.json({
            title: '가상 예매',
            summary: '상세 분석 요약',
            tasks: '',
            questions: '',
            teams: [],
            points: [
              ...input.existing.map((e: { id: string; text: string }) => point(e.id, e.text, 1)),
              ...(input.removed ?? []).map((e: { id: string; text: string }) =>
                point(e.id, e.text, 3)
              ),
            ],
          });
        }
        while (store('demo') === 'hold') await new Promise((done) => setTimeout(done, 50));
        const [one, two] = JSON.parse(store('labels') ?? '["조회","등록"]');
        const item = (id: string, label: string, point: string) => ({
          id,
          type: 'button',
          label,
          value: '1',
          required: false,
          point,
        });
        return Response.json(
          task === 'layout'
            ? {
                summary: store('summary') ?? '첫 시연',
                css: '',
                html:
                  '<section data-screen="a"><button id="find" data-point="R1" data-go="b">' +
                  one +
                  '</button></section><section data-screen="b"><button id="add" data-point="R2" data-go="a">' +
                  two +
                  '</button></section>',
              }
            : {
                summary: '첫 시연',
                accent: '#174399',
                screens: [
                  { title: '예매', items: [item('find', one, 'R1'), item('add', two, 'R2')] },
                ],
              }
        );
      };
    },
    Array.from({ length: 10 }, (_, i) => long(i + 1))
  );
}
async function draft(p: Page) {
  await p.getByLabel('회의 내용').fill('좌석 조회\n예매 등록\n정산 내역');
  await click(p, 'AI로 정리하기');
  const dialog = p.getByRole('dialog', { name: '이렇게 정리할까요?' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('입력칸에 남은 주소를 먼저 읽고 전송 범위를 확인한 뒤에만 분석한다', async ({ page: p }) => {
  await fakeServer(p);
  await p.goto('/meetings/new');
  await p.getByLabel('회의 내용').fill('직접 쓴 회의 내용');
  await p.getByLabel('자료 링크').fill('https://www.notion.so/team/Plan-' + 'a'.repeat(32));
  await click(p, 'AI로 정리하기');
  await expect(p.getByText('자료 1개', { exact: true })).toBeVisible();
  await expect(p.getByRole('alert')).toContainText('먼저 읽었습니다');
  expect(await sent(p)).toEqual([]);
  const scope = p.getByRole('region', { name: 'AI에 보내는 범위' });
  await expect(scope).toContainText('문서 2개');
  await expect(scope).toContainText('5. 1차 시연');
  // 읽을 수 없는 주소도 본문 없는 링크로 이름을 보여 준다.
  await p.getByLabel('자료 링크').fill('https://example.com/policy');
  await click(p, 'AI로 정리하기');
  await expect(scope).toContainText('본문이 없어 보내지 않는 링크');
  await expect(scope).toContainText('https://example.com/policy');
  expect(await sent(p)).toEqual([]);
  await click(p, 'AI로 정리하기');
  await expect(p.getByRole('dialog')).toBeVisible();
  expect(JSON.stringify(await sent(p))).toContain('노션 회의록 본문');
});

for (const [name, width, height] of [
  ['좁은 화면', 390, 740],
  ['데스크톱', 1280, 800],
] as const)
  test('긴 안건 10개를 잘리지 않게 검토한다 · ' + name, async ({ page: p }) => {
    await p.setViewportSize({ width, height });
    await fakeServer(p);
    await p.goto('/meetings/new');
    await set(p, 'long', '1');
    const dialog = await draft(p);
    const box = (await dialog.boundingBox())!;
    expect(box.width).toBeGreaterThan(width > 800 ? 800 : 340);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
    const title = dialog.getByRole('heading', { name: '이렇게 정리할까요?' });
    const submit = dialog.getByRole('button', { name: '확인하고 시연 만들기' });
    const last = dialog.getByLabel('안건 10', { exact: true });
    await last.scrollIntoViewIfNeeded();
    // 목록만 스크롤하므로 마지막 안건을 볼 때도 제목과 실행 버튼이 화면 안에 있다.
    for (const part of [title, submit, last]) await expect(part).toBeInViewport({ ratio: 1 });
    // 편집란은 문장 전체를 보여 주고 가로로 넘치지 않는다.
    const fits = await last.evaluate((el) => ({
      full: el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1,
      page: document.documentElement.scrollWidth <= innerWidth,
    }));
    expect(fits).toEqual({ full: true, page: true });
    // 안건 한 건의 처리와 버튼은 한 줄에 모은다.
    const tools = await dialog.getByRole('group').last().locator('.tools').boundingBox();
    expect(tools!.height).toBeLessThan(60);
    const inner = await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth);
    expect(inner).toBe(true);
  });

test('초안에서 고친 문구·요약·추가·삭제·순서가 상세 분석 뒤에도 남는다', async ({ page: p }) => {
  await fakeServer(p);
  await p.goto('/meetings/new');
  const dialog = await draft(p);
  await dialog.getByLabel('합의한 방향').fill('내가 정한 방향');
  await dialog.getByLabel('안건 1', { exact: true }).fill('좌석을 등급별로 조회');
  await click(p, '안건 3 삭제');
  await expect(dialog.getByText('이번 초안에서 뺀 안건 1개')).toBeVisible();
  await click(p, '안건 추가');
  await dialog.getByLabel('안건 3', { exact: true }).fill('예매 취소');
  await click(p, '안건 3 위로');
  await click(p, '확인하고 시연 만들기');
  await expect(p).toHaveURL(/studio$/);
  await p.locator('button.back').click();
  await expect(p.locator('.lead')).toHaveText('내가 정한 방향');
  const rows = p.locator('tr[id^="point-"]');
  await expect(rows.nth(0)).toContainText('좌석을 등급별로 조회');
  await expect(rows.nth(1)).toContainText('예매 취소');
  await expect(rows.nth(2)).toContainText('예매 등록');
  // 뺀 안건은 다시 발견돼도 시연에 넣지 않고 이유를 확인하게 한다.
  await expect(rows.nth(3)).toContainText('정산 내역');
  await expect(rows.nth(3)).toContainText('시연 제외');
  await expect(rows.nth(3)).toContainText('초안에서 뺀 안건');
});

test('상세 분석의 단계와 경과를 보여 주고, 취소한 뒤 자료를 다시 붙이지 않고 이어 간다', async ({
  page: p,
}) => {
  await fakeServer(p);
  await p.goto('/meetings/new');
  const dialog = await draft(p);
  await set(p, 'minutes', 'hold');
  await click(p, '확인하고 시연 만들기');
  const steps = dialog.getByRole('list', { name: '진행 단계' });
  await expect(steps.getByRole('listitem').filter({ hasText: '초안 저장' })).toContainText('완료');
  await expect(steps.locator('[aria-current="step"]')).toContainText('상세 분석 1/1 · 회의록');
  await expect(steps.getByRole('listitem').filter({ hasText: '시연 만들기' })).toContainText(
    '대기'
  );
  await expect(dialog.getByText(/경과 0분 [1-9]초/)).toBeVisible();
  await expect(dialog).toContainText('창을 닫거나 새로고침해도 서버가 계속합니다');
  await click(p, '분석 취소');
  await expect(dialog.getByRole('alert')).toContainText('취소');
  await click(p, '목록으로 이동');
  const row = p.getByRole('row').filter({ hasText: '가상 예매' });
  await expect(row).toContainText('분석 미완료');
  await expect(row).not.toContainText('정리 완료');
  await row.getByText('가상 예매').click();
  const panel = p.getByRole('region', { name: '상세 분석 상태' });
  await expect(panel).toContainText('상세 분석 중단 · 1/1');
  await expect(panel).toContainText('시연 대상 3개 중 원문 연결 0개');
  // 주 버튼의 글자와 바탕이 구분된다.
  const colors = await panel
    .getByRole('button', { name: '상세 분석 이어서 하기' })
    .evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).textDecorationLine]);
  expect(colors).toEqual(['rgb(255, 255, 255)', 'none']);
  await set(p, 'minutes', 'fail');
  await click(p, '상세 분석 이어서 하기');
  await expect(panel.getByRole('alert')).toContainText('Codex');
  await set(p, 'minutes', 'ok');
  await click(p, '상세 분석 이어서 하기');
  await expect(panel).toHaveCount(0);
  await expect(p.locator('#point-R1')).toContainText('근거 1줄');
  await p.reload();
  await expect(p.locator('#point-R1')).toContainText('근거 1줄');
  await expect(p.getByRole('region', { name: '상세 분석 상태' })).toHaveCount(0);
});

test('초안으로 미리보기한 시연은 앱·오프라인 HTML·진행 자료에 근거 미검증을 남긴다', async ({
  page: p,
}) => {
  await fakeServer(p);
  await p.goto('/meetings/new');
  const dialog = await draft(p);
  await set(p, 'minutes', 'fail');
  await click(p, '확인하고 시연 만들기');
  await expect(dialog.getByRole('alert')).toContainText('자세한 정리에 실패');
  await click(p, '회의 조회로 이동');
  await click(p, '초안으로 미리보기');
  await click(p, 'AI로 시연 생성');
  await expect(p.getByText(/근거 미검증 · .*시연 대상 3개 중 원문 연결 0개/)).toBeVisible();
  const saved = async (name: string) => {
    const wait = p.waitForEvent('download');
    await click(p, name);
    return readFile(await (await wait).path());
  };
  expect((await saved('합의 시연본 다운로드')).toString()).toContain('근거 미검증');
  await click(p, '시연본 관리');
  const zip = unzipSync(await saved('1차 시연본 저장 및 다운로드'));
  expect(strFromU8(zip['1차시연.html']!)).toContain('근거 미검증');
  expect(strFromU8(zip['시연진행자료.md']!)).toContain('근거 미검증');
});

test('저장 응답이 끊겨도 다시 확인하면 같은 회의 한 건만 남는다', async ({ page: p }) => {
  await fakeServer(p);
  await p.addInitScript(() => {
    // 서버 저장 환경을 흉내 낸다. 첫 저장은 성공했지만 응답이 끊긴다.
    const original = window.fetch;
    window.fetch = async (url, init) => {
      if (url !== '/__studio/meetings') return original(url, init);
      const { op, meeting } = JSON.parse(String(init?.body));
      const rows = JSON.parse(sessionStorage.getItem('db') ?? '[]') as {
        id: string;
        stamp: number;
      }[];
      if (op === 'list') return Response.json(rows);
      const old = rows.find((r) => r.id === meeting.id);
      if ((old?.stamp ?? 0) !== meeting.stamp - 1) return new Response('{}', { status: 409 });
      sessionStorage.setItem('db', JSON.stringify([meeting, ...rows.filter((r) => r !== old)]));
      if (!sessionStorage.getItem('cut')) {
        sessionStorage.setItem('cut', '1');
        throw new TypeError('Failed to fetch');
      }
      return Response.json({ saved: true });
    };
  });
  await p.goto('/meetings/new');
  const dialog = await draft(p);
  await click(p, '확인하고 시연 만들기');
  await expect(dialog.getByRole('alert')).toContainText('저장하지 못했습니다');
  await click(p, '확인하고 시연 만들기');
  await expect(p).toHaveURL(/studio$/);
  expect(await p.evaluate(() => JSON.parse(sessionStorage.getItem('db')!).length)).toBe(1);
});

test('요청 두 건 중 한 건만 바뀌면 실제 차이를 보여 주고, 같은 화면이면 버전을 만들지 않는다', async ({
  page: p,
}) => {
  await fakeServer(p);
  await p.goto('/meetings/refund/studio');
  await click(p, '수정사항 반영');
  await p.getByRole('checkbox', { name: '자유 레이아웃으로 생성' }).check();
  await click(p, 'AI로 수정사항 반영');
  await expect(p.getByLabel('시연 버전')).toContainText('v2');

  const frame = p.frameLocator('iframe');
  await click(p, '화면에 표시');
  await frame.getByRole('button', { name: '조회' }).click();
  await p.getByLabel('표시 ① 메모').fill('검색으로 바꾸기');
  // 버튼 위에 표시 핀이 놓이므로 다음 화면으로는 키보드로 넘어간다.
  await frame.getByRole('button', { name: '조회' }).press('Enter');
  await click(p, '화면에 표시');
  await frame.getByRole('button', { name: '등록' }).click();
  await p.getByLabel('표시 ② 메모').fill('예매로 바꾸기');

  // 설명만 바뀐 같은 화면: 새 버전을 만들지 않고 요청과 선택을 남긴다.
  await set(p, 'summary', '검색 기능을 추가했습니다');
  await click(p, '수정사항 반영');
  await p.getByLabel('추가 요청 (선택)').fill('버튼 문구 정리');
  await click(p, 'AI로 수정사항 반영');
  const dialog = p.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toContainText('새 버전을 만들지 않았습니다');
  await expect(dialog.getByRole('alert')).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByLabel('추가 요청 (선택)')).toHaveValue('버튼 문구 정리');
  await click(p, '취소');
  await expect(p.getByLabel('시연 버전')).toContainText('v2');
  await expect(p.getByRole('textbox', { name: '수정 요청' })).toHaveValue('버튼 문구 정리');
  await expect(p.getByText('화면 표시 2곳')).toBeVisible();
  await p.getByRole('textbox', { name: '수정 요청' }).fill('');

  // 두 요청 중 조회만 바뀐 응답.
  await set(p, 'labels', '["검색","등록"]');
  await set(p, 'demo', 'hold');
  await click(p, '수정사항 반영');
  await click(p, 'AI로 수정사항 반영');
  await expect(dialog.locator('[aria-current="step"]')).toContainText('v2 기준 · 요청 2건');
  await expect(dialog.getByText(/경과 0분/)).toBeInViewport();
  await set(p, 'demo', 'ok');
  const result = p.getByRole('region', { name: '수정 결과' });
  await expect(result).toContainText('v2 → v3 · 요청 2건');
  await expect(result.getByText('v2 → v3 · 요청 2건')).toBeInViewport();
  await expect(result.getByRole('listitem').filter({ hasText: '검색으로' })).toContainText(
    '차이 확인'
  );
  await expect(result.getByRole('listitem').filter({ hasText: '예매로' })).toContainText(
    '차이 없음'
  );
  await expect(result).toContainText('동작 미확인');
  await expect(result.getByText('검색 기능을 추가했습니다')).toBeHidden();
  // 반영되지 않은 표시만 다음 요청에 남는다.
  await expect(p.getByText('화면 표시 1곳')).toBeVisible();
  await expect(p.getByLabel('표시 ① 메모')).toHaveValue('예매로 바꾸기');

  // 이전과 이후의 같은 위치로 옮겨 본다.
  await result.getByRole('button', { name: '이전 화면' }).first().click();
  await expect(p.getByLabel('시연 버전')).toContainText('v2');
  await expect(frame.locator('.viewing')).toHaveText('조회');
  const bar = p.getByRole('status', { name: '수정 전후 비교' });
  await bar.getByRole('button', { name: 'v3에서 보기' }).click();
  await expect(p.getByLabel('시연 버전')).toContainText('v3');
  await expect(frame.locator('.viewing')).toHaveText('검색');
  await bar.getByRole('button', { name: '비교 끝내기' }).click();
  await expect(frame.locator('.viewing')).toHaveCount(0);
  await expect(p.getByLabel('표시 ① 메모')).toHaveValue('예매로 바꾸기');
  await p.reload();
  await expect(result).toContainText('v2 → v3 · 요청 2건');
});

test('시연 수정과 자료 덧붙이기도 남은 주소를 읽은 뒤에만 보낸다', async ({ page: p }) => {
  await fakeServer(p);
  await p.goto('/meetings/refund/studio');
  const box = p.getByRole('region', { name: '수정 요청' });
  await box.getByLabel('자료 링크').fill('https://www.notion.so/team/Plan-' + 'a'.repeat(32));
  await click(p, '수정사항 반영');
  const dialog = p.getByRole('dialog');
  await expect(dialog.getByText('자료 1개', { exact: true })).toBeVisible();
  await dialog.getByLabel('자료 링크').fill('https://example.com/policy');
  await click(p, 'AI로 수정사항 반영');
  await expect(dialog.getByRole('alert')).toContainText('먼저 읽었습니다');
  await expect(dialog.getByText('자료 2개', { exact: true })).toBeVisible();
  expect(await sent(p)).toEqual([]);
  await click(p, '취소');
  await expect(box.getByText('자료 2개', { exact: true })).toBeVisible();

  await p.goto('/meetings/refund');
  await click(p, '자료 덧붙이기');
  await dialog.getByLabel('자료 링크').fill('https://www.notion.so/team/Next-' + 'b'.repeat(32));
  await dialog.locator('.tools.end button').last().click();
  await expect(dialog.getByRole('alert')).toContainText('먼저 읽었습니다');
  expect(await sent(p)).toEqual([]);
});

test('등록 화면을 두 탭에서 열어도 다른 내용은 서로 덮지 않는다', async ({ page: a }) => {
  await a.goto('/meetings/new');
  await a.getByLabel('회의 내용').fill('첫 탭 회의');
  const b = await a.context().newPage();
  await b.goto('/meetings/new');
  await expect(b.getByLabel('회의 내용')).toHaveValue('첫 탭 회의');
  await b.getByLabel('회의 내용').fill('둘째 탭 회의');
  for (const [p, title] of [
    [a, '첫 탭 제목'],
    [b, '둘째 탭 제목'],
  ] as const) {
    await p.getByText('더 알려 주기').click();
    await p.getByLabel('회의 제목').fill(title);
    await click(p, 'AI 없이 등록');
    await expect(p.getByRole('heading', { name: title })).toBeVisible();
  }
  await a.goto('/meetings');
  await expect(a.getByRole('row').filter({ hasText: '첫 탭 제목' })).toHaveCount(1);
  await expect(a.getByRole('row').filter({ hasText: '둘째 탭 제목' })).toHaveCount(1);
});
