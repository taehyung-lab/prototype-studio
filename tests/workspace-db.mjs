// Start a mock server with PostgreSQL enabled on this port. Only the synthetic test row is removed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import postgres from 'postgres';
import { chromium } from '@playwright/test';

test('브라우저 간 회의와 버전 공유, 이전 편집 충돌 보호', async () => {
  const port = Number(process.env.STUDIO_PG_PORT);
  assert.ok(port > 0 && process.env.PGHOST && process.env.PGDATABASE);
  const base = 'http://127.0.0.1:' + port;
  const db = postgres({ max: 1 });
  const browser = await chromium.launch();
  const title = '저장 검증 ' + crypto.randomUUID();
  try {
    const a = await browser.newPage(),
      b = await browser.newPage();
    await a.goto(base + '/meetings/new');
    await a.getByText('더 알려 주기').click();
    await a.getByLabel('회의 제목').fill(title);
    await a.getByLabel('회의 내용').fill('환불 시점 확인');
    await a.getByRole('button', { name: 'AI 없이 등록', exact: true }).click();
    await a.getByText('프로토타입 생성').waitFor();
    const url = a.url();
    await b.goto(base + '/meetings');
    await b.getByText(title, { exact: true }).click();
    await b.getByText('내용 수정').click();
    await b.getByLabel('회의 제목').fill(title + ' 수정');
    await a.getByText('프로토타입 생성').click();
    await a.getByText('기타 옵션').click();
    await a.getByRole('checkbox', { name: 'AI 없이 예시 사용' }).check();
    await a.getByRole('button', { name: '예시 시연 생성', exact: true }).click();
    await a.getByText('HTML 다운로드').waitFor();
    await b.getByText('수정 저장').click();
    await b
      .getByText(/다른 창에서 변경/)
      .first()
      .waitFor();
    await b.goto(url + '/studio');
    await b.getByRole('tab', { name: /^의견/ }).click();
    await b.getByLabel(/의견 입력/).fill('금액 확인');
    await b.getByText('의견 등록').click();
    await b.getByText('금액 확인', { exact: true }).waitFor();
    await a.reload();
    await a.getByRole('tab', { name: /^의견/ }).click();
    await a.getByText('금액 확인', { exact: true }).waitFor();
    const [row] =
      await db`select payload from public.studio_workshop where payload->>'title'=${title}`;
    assert.equal(row.payload.versions.length, 1);
    assert.equal(row.payload.comments[0].text, '금액 확인');
    assert.equal(row.payload.sources[0].body, '환불 시점 확인');
  } finally {
    await browser.close();
    await db`delete from public.studio_workshop where payload->>'title' in (${title},${title + ' 수정'})`.finally(
      () => db.end()
    );
  }
});
