import { expect, test, type Page } from './studio-test';

// 1차 등록부터 2차 변경까지 가상 예매 회의로 확인한다. AI·노션·피그마 응답은 모두 가짜다.
type Sent = {
  task: string;
  input: { meeting: { points: { text: string }[] } } & Record<string, unknown>;
};
const click = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).click();
const sent = (p: Page) =>
  p.evaluate(() => JSON.parse(sessionStorage.getItem('sent') ?? '[]') as unknown) as Promise<
    Sent[]
  >;

async function fakeServer(page: Page) {
  await page.addInitScript(() => {
    const original = window.fetch;
    const plan = { state: '', note: '', refs: [] };
    const base = { status: '합의', scope: '반영', owner: '', conflict: '', plan };
    const image = () => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 8;
      return canvas.toDataURL('image/png');
    };
    window.fetch = async (url, init) => {
      const body = () => JSON.parse(String(init?.body));
      if (url === '/__studio/figma') return Response.json({ image: image() });
      if (url === '/__studio/notion') {
        const { url: link, file, child } = body();
        const edited = sessionStorage.getItem('edited');
        const log = JSON.parse(sessionStorage.getItem('read') ?? '[]');
        sessionStorage.setItem('read', JSON.stringify([...log, { link, child }]));
        const down = sessionStorage.getItem('down');
        if (down && link.includes(down.repeat(32)))
          return Response.json({ code: 'failed' }, { status: 500 });
        if (file)
          return Response.json({ bytes: btoa(file.startsWith('1') ? 'price list' : 'policy') });
        if (link.includes('b'.repeat(32)))
          return Response.json({
            body: edited ? '회의록 고친 내용' : '회의록 처음 내용',
            links: [
              { file: '11111111-1111-4111-8111-111111111111', name: '가격표.txt' },
              { file: '22222222-2222-4222-8222-222222222222', name: '정책.txt' },
              // 하위 문서 속 관련 없는 페이지는 읽지 않는다.
              { link: 'https://www.notion.so/' + 'c'.repeat(32), name: '점심 메모' },
            ],
          });
        return Response.json({
          body: '폴더 본문',
          links: [{ link: 'https://www.notion.so/' + 'b'.repeat(32), name: '10월 회의록' }],
          excluded: child ? [] : ['5. 1차 시연'],
        });
      }
      if (url !== '/__studio/ai') return original(url, init);
      const { task, input } = body();
      const log = JSON.parse(sessionStorage.getItem('sent') ?? '[]');
      sessionStorage.setItem('sent', JSON.stringify([...log, { task, input }]));
      if (task === 'agenda')
        return Response.json({
          title: '가상 예매',
          summary: '예매 등록',
          items: [{ text: '최대 4매', status: '합의', scope: '반영' }],
        });
      if (task === 'minutes') {
        // 이미지가 많으면 묶음별 결과(sections)를 합치는 요청에는 sources가 없다.
        const second = !!input.sources?.includes('최대 2매로 줄인다');
        const third = !!input.sources?.includes('최대 1매로 줄인다');
        const at = third
          ? /(S\d+:\d+) [^\n]*최대 1매로/.exec(input.sources)![1]
          : second
            ? /(S\d+:\d+) [^\n]*최대 2매로/.exec(input.sources)![1]
            : 'S1:1';
        return Response.json({
          title: '가상 예매',
          summary: '예매 등록',
          tasks: '',
          questions: '',
          teams: [],
          points: [
            {
              ...base,
              id: 'R1',
              text: third ? '1인당 최대 1매' : second ? '1인당 최대 2매' : '1인당 최대 4매',
              refs: [at],
              quote: third ? '최대 1매로 줄인다' : second ? '최대 2매로 줄인다' : '최대 4매',
              conflict: second ? '1차의 4매와 다르다' : '',
            },
            { ...base, id: 'R2', text: '좌석 선택', refs: ['S1:3'], quote: 'C-315' },
            {
              ...base,
              id: 'R3',
              text: '취소 수수료율',
              status: '미확정',
              scope: '결정 필요',
              refs: ['S1:4'],
              conflict: '수수료율을 정해야 한다',
            },
          ],
        });
      }
      if (sessionStorage.getItem('fail'))
        return Response.json({ code: 'provider' }, { status: 502 });
      const text = input.meeting.points.map((x: { text: string }) => x.text).join(' ');
      if (task === 'layout')
        return Response.json({
          summary: '예매',
          css: '',
          html:
            '<section data-screen="a"><p data-point="R1">' +
            text +
            '</p><input id="who"><button data-go="a" data-point="R2">등록</button></section>',
        });
      return Response.json({
        summary: '폼',
        accent: '#174399',
        screens: [
          {
            title: '예매',
            items: [
              { id: 'go', type: 'button', label: '등록', value: '1', required: false, point: 'R1' },
            ],
          },
        ],
      });
    };
  });
}
const notes = '합의: 1인당 최대 4매\n좌석번호\t가격\nC-315\t66,000\n검토 예정: 취소 수수료율';
async function register(p: Page) {
  await click(p, 'AI로 정리하기');
  await click(p, '확인하고 시연 만들기');
}

test('첫 생성이 실패해도 이어 하기가 같은 방식과 이미지, 근거로 요청하고 직접 고른 방식은 따른다', async ({
  page: p,
}) => {
  await fakeServer(p);
  await p.goto('/meetings/new');
  await p.evaluate(() => sessionStorage.setItem('fail', '1'));
  await p.getByLabel('회의 내용').fill(notes);
  await p.getByLabel('자료 링크').fill('https://www.figma.com/design/x/a?node-id=1-1');
  await click(p, '링크 추가');
  await expect(p.getByText('자료 1개', { exact: true })).toBeVisible();
  await register(p);
  // 정하지 못한 질문(R3)은 시연 생성을 막지 않는다. 여기서 멈춘 이유는 AI 시간 초과다.
  await expect(p.getByRole('alert')).toContainText('시연을 만들지 못했습니다');
  await click(p, '회의 조회로 이동');
  await click(p, '프로토타입 생성');
  await click(p, 'AI로 시연 생성');
  await expect(p.getByRole('alert')).toContainText('AI 생성에 실패했습니다');
  const [first, again] = (await sent(p)).filter((x) => !['agenda', 'minutes'].includes(x.task));
  expect(first!.task).toBe('layout');
  expect(first!.input.materials).toHaveLength(1);
  expect(JSON.stringify(first!.input.evidence)).toContain('66,000');
  expect(JSON.stringify(first!.input.evidence)).toContain('좌석번호');
  expect(again).toEqual(first);
  await p.getByRole('checkbox', { name: '자유 레이아웃으로 생성' }).uncheck();
  await p.evaluate(() => sessionStorage.removeItem('fail'));
  await click(p, 'AI로 시연 생성');
  await expect(p.getByLabel('시연 버전')).toContainText('v1');
  expect((await sent(p)).at(-1)!.task).toBe('design');
});

test('2차 회의가 바꾼 결정은 고를 때까지 막고, 채택하면 시연과 문서에 같은 내용이 나온다', async ({
  page: p,
}) => {
  await fakeServer(p);
  await p.goto('/meetings/new');
  await p.getByLabel('회의 내용').fill(notes);
  await register(p);
  await expect(p.frameLocator('iframe').getByText('1인당 최대 4매')).toBeVisible();
  await p.locator('button.back').click();
  await click(p, '자료 덧붙이기');
  await p.getByRole('dialog').getByLabel('내용', { exact: true }).fill('합의: 최대 2매로 줄인다');
  await click(p, '덧붙이기');

  const review = p.getByRole('region', { name: '확인할 변경' });
  await expect(review).toContainText('확인할 변경 1건');
  await expect(review.getByRole('group', { name: 'R1 확인' })).toContainText('1차의 4매와 다르다');
  await expect(review).toContainText('S2:1 합의: 최대 2매로 줄인다');
  await expect(review).toContainText('1인당 최대 4매');
  await click(p, '변경사항 반영');
  const send = p.getByRole('button', { name: 'AI로 수정사항 반영' });
  await expect(send).toBeDisabled();
  await p.getByText('기타 옵션').click();
  await p.getByRole('checkbox', { name: 'AI 없이 예시 사용' }).check();
  await expect(p.getByRole('button', { name: '예시 시연 생성' })).toBeDisabled();
  await p.getByRole('checkbox', { name: 'AI 없이 예시 사용' }).uncheck();

  await review.getByRole('button', { name: '제안 채택' }).click();
  await review.getByRole('button', { name: '선택한 1건 저장' }).click();
  await expect(review).toHaveCount(0);
  await send.click();
  await expect(p.frameLocator('iframe').getByText('1인당 최대 2매')).toBeVisible();
  const { input } = (await sent(p)).at(-1)!;
  expect(input.meeting.points.map((x) => x.text)).toEqual(['1인당 최대 2매', '좌석 선택']);
  expect(input.base).toMatchObject({ changed: ['R1'], removed: [] });
  expect(JSON.stringify(input.evidence)).toContain('최대 2매로 줄인다');
  expect(JSON.stringify(input.evidence)).not.toContain('최대 4매');
  await p.reload();
  await p.locator('button.back').click();
  await expect(p.locator('#point-R1')).toContainText('1인당 최대 2매');
  await expect(p.locator('#point-R1')).not.toContainText('시연 제외');
  await expect(p.locator('#point-R1')).toContainText('화면 1곳');
});

test('저장하지 않은 선택은 다음 차수의 새 제안에 적용되지 않는다', async ({ page: p }) => {
  await fakeServer(p);
  await p.goto('/meetings/new');
  await p.getByLabel('회의 내용').fill(notes);
  await register(p);
  await p.locator('button.back').click();
  const append = async (text: string) => {
    await click(p, '자료 덧붙이기');
    await p.getByRole('dialog').getByLabel('내용', { exact: true }).fill(text);
    await click(p, '덧붙이기');
    await expect(p.getByRole('dialog')).toHaveCount(0);
  };
  const review = p.getByRole('region', { name: '확인할 변경' });
  const adopt = review.getByRole('button', { name: '제안 채택' });
  await append('합의: 최대 2매로 줄인다');
  await adopt.click();
  await expect(adopt).toHaveAttribute('aria-pressed', 'true');
  await append('합의: 최대 1매로 줄인다');
  await expect(review).toContainText('S3:1 합의: 최대 1매로 줄인다');
  await expect(adopt).toHaveAttribute('aria-pressed', 'false');
  await expect(review.getByRole('button', { name: '선택한 0건 저장' })).toBeDisabled();
  // 새 제안을 보고 다시 고르면 저장된다.
  await adopt.click();
  await review.getByRole('button', { name: '선택한 1건 저장' }).click();
  await expect(review).toHaveCount(0);
  await expect(p.locator('#point-R1')).toContainText('1인당 최대 1매');
});

test('같은 폴더를 다시 읽으면 바뀐 자료만 더하고 같은 페이지의 첨부는 따로 둔다', async ({
  page: p,
}) => {
  await fakeServer(p);
  await p.goto('/meetings/new');
  const folder = 'https://www.notion.so/team/Folder-' + 'a'.repeat(32);
  await p.getByLabel('자료 링크').fill(folder);
  await click(p, '링크 추가');
  await expect(p.getByText('자료 4개', { exact: true })).toBeVisible();
  await expect(p.getByText('‘5. 1차 시연’부터는 읽지 않았습니다')).toBeVisible();
  await click(p, 'AI 없이 등록');
  const sources = p.getByRole('complementary', { name: '원본 및 참고 자료' });
  await expect(sources).toContainText('S4 · 기타 · 1차');

  await click(p, '자료 덧붙이기');
  const dialog = p.getByRole('dialog');
  // 같은 페이지를 다른 주소 표기로 넣어도 같은 자료로 본다.
  await dialog.getByLabel('자료 링크').fill('https://app.notion.com/p/' + 'a'.repeat(32));
  await click(p, '링크 추가');
  await expect(dialog.getByText('내용이 같아 건너뛴 자료 4개')).toBeVisible();
  await expect(dialog.getByText('자료 0개', { exact: true })).toBeVisible();

  await p.evaluate(() => sessionStorage.setItem('edited', '1'));
  await dialog.getByLabel('자료 링크').fill(folder);
  await click(p, '링크 추가');
  await expect(dialog.getByText('이전과 달라져 새로 추가한 자료 1개')).toBeVisible();
  await dialog.getByRole('checkbox', { name: 'AI로 다시 정리' }).uncheck();
  await click(p, '덧붙이기');
  await expect(sources).toContainText('S5 · 회의록 · 2차');
  await expect(sources).toContainText('회의록 처음 내용');
  await expect(sources).toContainText('회의록 고친 내용');
  await expect(sources.locator('.material')).toHaveCount(5);
});

test('읽지 못한 하위 회의록은 다시 읽어도 하위 문서로 끝까지 읽고 제자리에서 바뀐다', async ({
  page: p,
}) => {
  await fakeServer(p);
  await p.goto('/meetings/new');
  const read = () =>
    p.evaluate(() => {
      const log = JSON.parse(sessionStorage.getItem('read') ?? '[]') as {
        link: string;
        child: boolean;
      }[];
      sessionStorage.removeItem('read');
      return log.map((x) => [x.link.slice(-1), x.child]);
    });
  const down = (page: string) => p.evaluate((x) => sessionStorage.setItem('down', x), page);
  const count = (n: number) =>
    expect(p.getByText('자료 ' + n + '개', { exact: true })).toBeVisible();

  // 시작 폴더가 실패하면 다시 읽을 때도 시작 폴더로 읽는다.
  await down('a');
  await p.getByLabel('자료 링크').fill('https://www.notion.so/' + 'a'.repeat(32));
  await click(p, '링크 추가');
  await count(1);
  expect(await read()).toEqual([['a', false]]);
  await down('b');
  await click(p, '다시 읽기');
  await count(2);
  expect(await read()).toEqual([
    ['a', false],
    ['b', true],
  ]);
  // 두 번째도 실패하면 그 자리에 실패한 자료가 하나만 남는다.
  await click(p, '다시 읽기');
  await expect(p.getByRole('alert')).toContainText('읽지 못');
  await count(2);
  expect(await read()).toEqual([['b', true]]);
  await down('');
  await click(p, '다시 읽기');
  // 회의록 1개와 그 안의 첨부 2개만 더해지고, 관련 없는 페이지(c)는 읽지 않는다.
  await count(4);
  await expect(p.getByRole('button', { name: '다시 읽기' })).toHaveCount(0);
  const reads = await read();
  expect(reads[0]).toEqual(['b', true]);
  expect(reads.map(([page]) => page)).not.toContain('c');
});

test('시안이 12장이면 보내지 못한 2장의 이름을 알리고 만든 버전에도 남긴다', async ({
  page: p,
}) => {
  await fakeServer(p);
  await p.goto('/meetings/new');
  await p.getByLabel('회의 내용').fill(notes);
  const buffer = Buffer.from(
    await p.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 8;
      return canvas.toDataURL('image/png').split(',')[1]!;
    }),
    'base64'
  );
  await p.locator('[type=file]').setInputFiles(
    Array.from({ length: 12 }, (_, i) => ({
      name: '시안' + (i + 1) + '.png',
      mimeType: 'image/png',
      buffer,
    }))
  );
  await expect(p.getByText('자료 12개', { exact: true })).toBeVisible();
  await p.evaluate(() => sessionStorage.setItem('fail', '1'));
  await register(p);
  await expect(p.getByRole('alert')).toContainText('시연을 만들지 못했습니다');
  await click(p, '회의 조회로 이동');
  await click(p, '프로토타입 생성');
  const notice = p.getByRole('dialog').getByText('보내지 않거나 확인하지 못한 자료 2건');
  await expect(notice).toBeVisible();
  await expect(p.getByRole('dialog')).toContainText('시안11.png');
  await expect(p.getByRole('dialog')).toContainText('시안12.png');
  await p.evaluate(() => sessionStorage.removeItem('fail'));
  await click(p, 'AI로 시연 생성');
  await expect(p.getByText('만들 때 보내지 않았거나 확인하지 못한 자료 2건')).toBeVisible();
  expect((await sent(p)).at(-1)!.input.materials).toHaveLength(10);
});
