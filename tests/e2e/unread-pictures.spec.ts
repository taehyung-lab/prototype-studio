import { expect } from '@playwright/test';
import { test } from './studio-test';

/** 1쪽은 글만, 2쪽은 글과 그림이 있는 PDF. */
function pdf() {
  const text = (word: string) => `BT /F 12 Tf 20 100 Td (${word}) Tj ET`;
  const stream = (dict: string, data: string) =>
    `<<${dict}/Length ${data.length}>>\nstream\n${data}\nendstream`;
  const page = (content: number, extra = '') =>
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents ${content} 0 R/Resources<</Font<</F 7 0 R>>${extra}>>>>`;
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>',
    page(5),
    page(6, '/XObject<</P 8 0 R>>'),
    stream('', text('Refund rule')),
    stream('', text('Seat map') + ' q 50 0 0 50 0 0 cm /P Do Q'),
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
    stream(
      '/Type/XObject/Subtype/Image/Width 8/Height 8/ColorSpace/DeviceGray/BitsPerComponent 1',
      'AAAAAAAA'
    ),
  ];
  let out = '%PDF-1.4\n';
  const at = objects.map((object, i) => {
    const start = out.length;
    out += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return start;
  });
  const xref = out.length;
  const rows = at.map((n) => String(n).padStart(10, '0') + ' 00000 n \n').join('');
  return `${out}xref\n0 9\n0000000000 65535 f \n${rows}trailer\n<</Size 9/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
}

test('PDF에서 그림이 있는 쪽과 빈 뷰어를 보내기 전에 알린다', async ({ page: p }) => {
  await p.goto('/meetings/new');
  await p.locator('input[type=file]').setInputFiles([
    { name: '좌석.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf(), 'latin1') },
    {
      name: '기획안.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ 합의: '발권은 한 번만', apiToken: 'hidden-value-1' })),
    },
    {
      name: '읽기용.html',
      mimeType: 'text/html',
      buffer: Buffer.from(
        '<button>저장</button><script>' + 'draw(state);'.repeat(200) + '</script>'
      ),
    },
  ]);
  const scope = p.getByRole('region', { name: 'AI에 보내는 범위' });
  await expect(scope).toContainText('문서 3개');
  await expect(scope).toContainText('좌석.pdf · 그림이 있는 1쪽(2쪽)의 그림을 읽지 않음');
  await expect(scope).toContainText('기획안.json · 비밀값으로 보이는 항목 1개를 뺌');
  await expect(scope).toContainText('내용이 든 원본');
  await expect(p.getByLabel('좌석.pdf 본문')).toHaveValue(/Refund rule[\s\S]*Seat map/);
  expect(await p.evaluate(() => JSON.stringify(localStorage))).not.toContain('hidden-value-1');
});
