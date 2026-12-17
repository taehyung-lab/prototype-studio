import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { start } from './server.ts';
import postgres from 'postgres';
import { chromium } from '@playwright/test';

test('한 팀의 실제 저장, 중복 방지, 권한과 재시작', async () => {
  if (process.env.PGDATABASE !== 'studio_test') throw Error('PGDATABASE=studio_test required');
  const db = postgres({ onnotice: () => {} });
  const schema = 'test_' + randomUUID().replaceAll('-', '');
  await db`create schema ${db(schema)}`;
  let app, browser;
  const password = randomUUID();
  try {
    app = await start(0, schema);
    async function api(path, body, token) {
      const response = await fetch(app.url + '/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: response.status, data: (await response.json()).data };
    }
    const owner = { loginId: 'owner', password };
    assert.equal((await api('meetings')).status, 401);
    browser = await chromium.launch();
    const first = await browser.newPage();
    await first.goto(app.url);
    await first.getByRole('heading', { name: '첫 관리자 계정 만들기' }).waitFor();
    await first.getByLabel('아이디').fill(owner.loginId);
    await first.getByLabel('비밀번호').fill(password);
    await first.getByRole('button', { name: '계정 만들기' }).click();
    await first.getByRole('heading', { name: '회의 목록' }).waitFor();
    await first.close();
    const setup = await api('auth/sign-in', owner);
    assert.equal(setup.status, 200);
    const token = setup.data.accessToken;
    assert.equal((await api('auth/setup', owner)).status, 409);
    const input = {
      requestId: randomUUID(),
      title: '환불 회의',
      meetingDate: '2026-12-17',
      notes: '운영팀: 선택 금액',
      reference: '검토 전',
      link: 'https://example.org/plan',
      file: null,
    };
    for (const bad of [
      { notes: ' ', reference: '' },
      { link: 'javascript:alert(1)' },
      { meetingDate: '2026-02-30' },
    ]) {
      assert.equal((await api('meetings', { ...input, ...bad }, token)).status, 400);
    }
    assert.equal(
      (
        await api(
          'meetings',
          { ...input, file: { name: '본문.md', body: '문'.repeat(40000) } },
          token
        )
      ).status,
      400
    );
    const [a, b] = await Promise.all([
      api('meetings', input, token),
      api('meetings', input, token),
    ]);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.ok(a.data.id);
    assert.equal(a.data.id, b.data.id);
    assert.equal((await api('meetings', { ...input, title: '다른 제목' }, token)).status, 409);
    assert.equal(
      (await api('meetings?keyword=' + encodeURIComponent('환불'), null, token)).data.total,
      1
    );
    assert.equal((await api('meetings/' + a.data.id, null, token)).data.link, input.link);
    assert.equal((await api('meetings?keyword=%25', null, token)).data.total, 0);
    assert.equal((await api('meetings/' + randomUUID(), null, token)).status, 404);
    const [count] = await db`select count(*)::int as n from ${db(schema + '.analysis_jobs')}`;
    assert.equal(count.n, 1);
    // 대기 요청을 쓸 수 없을 때 회의와 자료도 남지 않아야 한다.
    await db`alter table ${db(schema + '.analysis_jobs')} add constraint reject_job check (false) not valid`;
    assert.equal((await api('meetings', { ...input, requestId: randomUUID() }, token)).status, 500);
    await db`alter table ${db(schema + '.analysis_jobs')} drop constraint reject_job`;
    const [savedRows] =
      await db`select (select count(*)::int from ${db(schema + '.meetings')}) meetings, (select count(*)::int from ${db(schema + '.sources')}) sources`;
    assert.equal(savedRows.meetings, 1);
    assert.equal(savedRows.sources, 3);
    await db`update ${db(schema + '.accounts')} set role='operations'`;
    assert.equal((await api('meetings', { ...input, requestId: randomUUID() }, token)).status, 403);
    assert.equal((await api('meetings/' + a.data.id, null, token)).data.notes, input.notes);
    await db`update ${db(schema + '.accounts')} set role='admin'`;

    const page = await browser.newPage();
    page.setDefaultTimeout(15000);
    const click = (name) => page.getByRole('button', { name, exact: true }).click();
    await page.goto(app.url);
    await page.getByLabel('아이디').fill(owner.loginId);
    await page.getByLabel('비밀번호').fill(password);
    await click('로그인');
    await page.getByText(input.title, { exact: true }).waitFor();
    await click('회의 등록');
    await page.getByRole('heading', { name: '회의 등록' }).waitFor();
    await page.getByLabel('회의 제목').fill('가입 정책 검토');
    await page.getByLabel('회의 내용').fill('기획팀: 가입 후 안내');
    await page.locator('input[type=file]').setInputFiles({
      name: '기획.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from('메일을 확인하세요'),
    });
    await click('등록하고 정리 요청');
    await page.getByText('메일을 확인하세요', { exact: true }).waitFor();
    const saved = page.url();
    await page.reload();
    await page.getByText('메일을 확인하세요', { exact: true }).waitFor();
    const port = Number(new URL(app.url).port);
    await app.close();
    app = await start(port, schema);
    await page.goto(saved);
    await page.getByText('메일을 확인하세요', { exact: true }).waitFor();
    await page.getByText('기획팀: 가입 후 안내', { exact: true }).waitFor();
    await click('회의 목록');
    await page.getByRole('heading', { name: '회의 목록' }).waitFor();
    await page.getByRole('button', { name: '회의 등록' }).waitFor();
    await page.getByText('가입 정책 검토', { exact: true }).waitFor();
    await page.getByLabel('회의 제목').fill('환불');
    await click('검색');
    await page.getByText('가입 정책 검토', { exact: true }).waitFor({ state: 'hidden' });
    await page.getByText(input.title, { exact: true }).click();
    await page.getByText(input.reference, { exact: true }).waitFor();
    await click('회의 목록');
    await page.getByRole('heading', { name: '회의 목록' }).waitFor();
    assert.equal(await page.getByLabel('회의 제목').inputValue(), '환불');
    for (const [label, content] of [
      ['회의 내용', '운영팀 요청 사항'],
      ['참고 문서 본문', '기획팀 검토 사항'],
      ['파일', '운영팀: 기호 � 표시는 제거할 것'],
    ]) {
      await click('회의 등록');
      await page.getByRole('heading', { name: '회의 등록' }).waitFor();
      const title = label + ' 단독 등록';
      await page.getByLabel('회의 제목').fill(title);
      if (label === '파일') {
        const upload = (buffer) =>
          page.locator('input[type=file]').setInputFiles({
            name: '문서.txt',
            mimeType: 'text/plain',
            buffer,
          });
        await upload(Buffer.from([0xff, 0x61]));
        await click('등록하고 정리 요청');
        await page.getByText('내용이 있는 UTF-8 텍스트 파일을 선택하세요.').first().waitFor();
        await upload(Buffer.from(content));
      } else {
        await page.getByLabel(label).fill(content);
      }
      await click('등록하고 정리 요청');
      await page.getByRole('heading', { name: title, exact: true }).waitFor();
      await page.getByText(content, { exact: true }).waitFor();
      await click('회의 목록');
      await page.getByRole('heading', { name: '회의 목록' }).waitFor();
    }
    await click('로그아웃');
    await page.getByLabel('아이디').waitFor();
  } finally {
    await browser?.close();
    await app?.close();
    await db`drop schema ${db(schema)} cascade`;
    await db.end();
  }
});
