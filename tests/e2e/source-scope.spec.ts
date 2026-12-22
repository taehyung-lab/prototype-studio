import { readFile } from 'node:fs/promises';
import { strToU8, zipSync } from 'fflate';
import type { AskAI } from '../../server/jobs';
import { expect, test } from './studio-test';

// 시트별 용도 추천은 고르기 전까지 아무것도 빼지 않고, 고른 뒤에는 뺀 범위와 되돌리는 방법이 보이는지 확인한다.
const cell = (text: string) => `<c t="inlineStr"><is><t>${text}</t></is></c>`;
const sheet = (rows: string[][]) =>
  strToU8(
    `<worksheet>${rows.map((r) => `<row>${r.map(cell).join('')}</row>`).join('')}</worksheet>`
  );
const workbook = Buffer.from(
  zipSync({
    'xl/workbook.xml': strToU8(
      '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
        '<sheet name="문구" sheetId="1" r:id="a"/><sheet name="옛 문구" sheetId="2" state="hidden" r:id="b"/></sheets></workbook>'
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships><Relationship Id="a" Target="worksheets/sheet1.xml"/><Relationship Id="b" Target="worksheets/sheet2.xml"/></Relationships>'
    ),
    'xl/comments1.xml': strToU8(
      '<comments><commentList><comment ref="B3"><text/></comment></commentList></comments>'
    ),
    'xl/worksheets/sheet1.xml': sheet([
      ['키', '한국어', '영어', '비고'],
      ...Array.from({ length: 60 }, (_, i) => ['m.' + i, '문구 ' + i, 'Copy ' + i]),
      ['m.x', '환불', 'Refund', '환불은 3일 안에 하기로 함'],
    ]),
    'xl/worksheets/sheet2.xml': sheet([
      ['키', '한국어'],
      ['old.1', '예전 문구'],
    ]),
  })
);
type Input = {
  sources: string;
  partial?: boolean;
  existing: { id: string; text: string }[];
  previous?: { evidence: { lines: string[] }[] };
};

test('시트를 값만 찾기로 고르고, 전체로 되돌리고, 다음 차수에는 바뀐 자료만 읽는다', async ({
  page: p,
  studio,
}, info) => {
  const minutes: Input[] = [];
  const ask: AskAI = async (task, raw) => {
    const input = raw as Input;
    if (task === 'agenda')
      return {
        title: '가상 예매',
        summary: '방향',
        items: [{ text: '조회', status: '합의', scope: '반영' }],
      };
    if (task !== 'minutes')
      return {
        summary: '시연',
        css: '',
        html: '<section data-screen="a"><button id="find" data-point="R1" data-go="a">조회</button></section>',
        accent: '#174399',
        screens: [
          {
            title: '예매',
            items: [
              {
                id: 'find',
                type: 'button',
                label: '조회',
                value: '1',
                required: false,
                point: 'R1',
              },
            ],
          },
        ],
      };
    minutes.push(input);
    const points =
      input.previous || (input.partial && !input.sources.includes('S1:1 ')) ? [] : input.existing;
    return {
      title: '가상 예매',
      summary: '정리',
      tasks: '',
      questions: '',
      teams: [],
      points: points.map(({ id, text }) => ({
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
  };
  studio.ask = ask;
  await p.goto('/meetings/new');
  await p.getByLabel('회의 내용').fill('조회를 넣기로 함. 문구 12 자리를 고친다');
  await p.getByLabel('자료 파일').setInputFiles([
    { name: '다국어.xlsx', mimeType: 'application/octet-stream', buffer: workbook },
    {
      name: '회의록.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(('가'.repeat(79) + '\n').repeat(1500)),
    },
  ]);
  const scope = p.getByRole('region', { name: 'AI에 보내는 범위' });
  const areas = p.getByRole('list', { name: '다국어.xlsx 용도' });
  await expect(areas).toContainText('문구 · 혼합 추천');
  await expect(areas).toContainText('환불은 3일 안에 하기로 함');
  await expect(scope).toContainText('셀 메모 1개(B3)를 읽지 않음');
  await expect(scope).toContainText('다국어.xlsx · 옛 문구');
  // 추천만으로는 빼지 않는다.
  const choice = areas.getByRole('checkbox', { name: '문구의 표는 값만 찾기' });
  await expect(choice).not.toBeChecked();
  await expect(scope).not.toContainText('분석하지 않는 부분');
  await choice.focus();
  await p.keyboard.press('Space');
  await expect(choice).toBeChecked();
  await expect(scope).toContainText('다국어.xlsx · 문구 · 반복 값 59줄');
  await expect(areas).toContainText('반대 내용을 모른 채');
  await expect(scope).toContainText('일부 범위만 분석합니다');
  await expect(p.getByText(/자료 읽기에 \d+분 \d+초 걸렸습니다/)).toBeVisible();
  for (const width of [390, 1280]) {
    await p.setViewportSize({ width, height: 900 });
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await p.screenshot({ path: info.outputPath('scope-' + width + '.png'), fullPage: true });
  }
  await p.getByRole('button', { name: 'AI로 정리하기', exact: true }).click();
  await p.getByRole('button', { name: '확인하고 시연 만들기' }).click();
  await expect(p.getByTitle('시연 화면', { exact: true })).toBeVisible();
  await expect(p.getByText(/^일부 범위만 분석 · /)).toBeVisible();
  await p.getByRole('button', { name: '시연본 관리' }).click();
  await expect(p.getByText(/일부 범위만 분석 .*전달 파일에도 표시합니다/)).toBeVisible();
  await p.keyboard.press('Escape');
  const sent = () => minutes.map((x) => x.sources ?? '').join('\n');
  expect(sent()).toContain('m.12\t문구 12');
  expect(sent()).toContain('환불은 3일 안에 하기로 함');
  expect(sent()).not.toContain('m.13\t');

  await p.locator('button.back').click();
  const panel = p.getByRole('region', { name: '상세 분석 상태' });
  await expect(panel).toContainText('일부 범위만 읽음');
  await panel.getByText('확인하지 않은 범위').click();
  await expect(panel).toContainText('반복 값 59줄');
  const times = p.getByLabel('걸린 시간');
  for (const label of ['자료 읽기', '초안 AI', '초안 검토', '상세 분석 AI', '시연 AI'])
    await expect(times).toContainText(label);
  await expect(times).not.toContainText('다국어');
  await p.getByRole('button', { name: '문서 다운로드' }).click();
  const [file] = await Promise.all([
    p.waitForEvent('download'),
    p.getByRole('button', { name: 'Markdown' }).click(),
  ]);
  expect(await readFile(await file.path(), 'utf8')).toMatch(/일부 범위만 분석 .*반복 값 59줄/);
  await p.emulateMedia({ media: 'print' });
  await expect(p.getByText(/일부 범위만 분석 · 다음 범위/)).toBeVisible();
  await p.emulateMedia({ media: 'screen' });
  minutes.length = 0;
  await panel.getByRole('button', { name: '전체 자료 다시 분석' }).click();
  await expect(panel).toHaveCount(0);
  expect(sent()).toContain('m.13\t');

  minutes.length = 0;
  await p.getByRole('button', { name: '자료 덧붙이기' }).click();
  const dialog = p.getByRole('dialog', { name: '자료 덧붙이기' });
  const changed = dialog.getByRole('checkbox', { name: '바뀐 자료만 새로 읽기' });
  await expect(changed).not.toBeChecked();
  await dialog.getByLabel('내용', { exact: true }).fill('인사만 나눔');
  await changed.click();
  await dialog.getByRole('button', { name: '덧붙이기', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(minutes).toHaveLength(1);
  expect(minutes[0]!.sources).toMatch(/^S4 · 회의록 · 2차/);
  expect(minutes[0]!.previous!.evidence[0]!.lines[0]).toContain('조회를 넣기로 함');
  await expect(panel).toContainText('일부 범위만 읽음');
  await expect(p.getByRole('row', { name: /^R1 1차 조회/ })).toContainText('합의');
});
