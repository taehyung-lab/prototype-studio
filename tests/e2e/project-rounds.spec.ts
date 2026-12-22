import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { unzipSync, strFromU8 } from 'fflate';

test('관련 자료 읽기 실패를 복구하고 두 차수의 독립 시연본을 보존한다', async ({ page: p }) => {
  await p.addInitScript(() => {
    const fetch = window.fetch;
    let attempts = 0;
    window.fetch = async (url, init) => {
      if (url === '/__studio/notion') {
        const { url: link, file } = JSON.parse(String(init?.body));
        if (file)
          return ++attempts === 1
            ? new Response(null, { status: 502 })
            : Response.json({ bytes: btoa('reservation') });
        if (link.endsWith('child'))
          return Response.json({
            body: '예약을 등록한다',
            links: [{ file: '1', name: '첨부.txt' }],
          });
        return Response.json({
          body: '예약 화면',
          links: [
            { link: 'https://notion.so/child', name: '개발 회의록' },
            { link: 'https://notion.so/child', name: '중복' },
          ],
        });
      }
      if (url !== '/__studio/ai') return fetch(url, init);
      const { task, input } = JSON.parse(String(init?.body));
      if (task === 'agenda')
        return Response.json({
          title: '가상 예약',
          summary: input.sources.includes('reservation') ? '자료 확인' : '누락',
          items: [{ text: '예약 등록', status: '합의' }],
        });
      if (task === 'minutes')
        return Response.json({
          title: '가상 예약',
          summary: '등록',
          tasks: '',
          questions: '',
          teams: [],
          points: [
            {
              id: 'R1',
              text: '예약 등록',
              status: '합의',
              refs: ['S2:1'],
              quote: '예약을 등록한다',
              scope: '반영',
              conflict: '',
              owner: '',
              plan: { state: '', note: '', refs: [] },
            },
          ],
        });
      if (task === 'layout')
        return Response.json({
          summary: '신규',
          css: '',
          html: '<section data-screen="list"><input id="room"><button data-point="R1" data-go="saved">예약 등록</button></section><section data-screen="saved"><output data-bind="room"></output><button data-go="list">돌아가기</button></section>',
        });
      return new Response(null, { status: 500 });
    };
  });
  const click = (name: string) => p.getByRole('button', { name, exact: true }).click();
  await p.goto('/meetings');
  await click('회의 등록');
  await p.getByLabel('자료 링크').fill('https://notion.so/project');
  await click('링크 추가');
  await click('다시 읽기');
  await expect(p.getByText('자료 3개', { exact: true })).toBeVisible();
  await click('AI로 정리하기');
  await expect(p.getByLabel('합의한 방향')).toHaveValue('자료 확인');
  await click('확인하고 시연 만들기');
  const frame = p.frameLocator('iframe');
  await frame.locator('input').fill('A회의실');
  await frame.getByText('예약 등록').click();
  await expect(frame.locator('output')).toHaveText('A회의실');
  await click('시연본 관리');
  async function download(name: string) {
    const wait = p.waitForEvent('download');
    await click(name);
    return unzipSync(await readFile(await (await wait).path()));
  }
  const first = await download('1차 시연본 저장 및 다운로드');
  expect(strFromU8(first['1차시연.html']!)).toContain('예약 등록');
  await p.getByText('문구 직접 수정').click();
  await p.getByLabel('기존 문구').fill('예약 등록');
  await p.getByLabel('새 문구').fill('예약 완료');
  await click('새 버전으로 저장');
  await expect(frame.getByText('예약 완료')).toBeVisible();
  await click('시연본 관리');
  const second = await download('2차 시연본 저장 및 다운로드');
  expect(strFromU8(second['변경내역.md']!)).toContain('예약 등록 → 예약 완료');
  await p.reload();
  await click('시연본 관리');
  const wait = p.waitForEvent('download');
  await p.getByRole('button', { name: '다시 다운로드' }).first().click();
  expect(strFromU8(unzipSync(await readFile(await (await wait).path()))['1차시연.html']!)).toEqual(
    strFromU8(first['1차시연.html']!)
  );
});
