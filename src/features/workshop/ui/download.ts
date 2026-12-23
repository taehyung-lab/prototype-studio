import { strToU8, zipSync } from 'fflate';
import type { Notes } from '../model/meeting';
import { escapeText } from '../model/escape-text';

export function download(name: string, body: string | Uint8Array, type: string) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(
    new Blob([typeof body === 'string' ? body : new Uint8Array(body)], { type })
  );
  a.href = url;
  a.download = name.replace(/[\\/:*?"<>|]/g, '-');
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
/** notice는 문서 머리에 적을 주의다(예: 일부 범위만 분석). */
export function exportNotes(n: Notes, format: 'Word' | 'Markdown' | 'PDF', notice = '') {
  const lines = [
    '# ' + n.title,
    n.date,
    ...(notice ? [notice] : []),
    '## 핵심 요약',
    n.summary,
    '## 요구사항',
    ...n.points.map((p, i) => i + 1 + '. ' + p.text),
    '## 팀별 업무 및 담당자',
    n.tasks || '미정',
    '## 확인할 사항',
    n.questions || '없음',
  ]
    .join('\n')
    .split('\n');
  if (format === 'Markdown')
    return download(n.title + '.md', lines.join('\n'), 'text/markdown;charset=utf-8');
  if (format === 'PDF') {
    window.print();
    return;
  }
  const xml = lines
    .map((line) => {
      const heading = line.startsWith('#');
      return (
        '<w:p><w:r>' +
        (heading ? '<w:rPr><w:b/><w:sz w:val="30"/></w:rPr>' : '') +
        '<w:t xml:space="preserve">' +
        escapeText(line.replace(/^##? /, '')) +
        '</w:t></w:r></w:p>'
      );
    })
    .join('');
  const file = zipSync({
    '[Content_Types].xml': strToU8(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
    ),
    '_rels/.rels': strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
    ),
    'word/document.xml': strToU8(
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
        xml +
        '</w:body></w:document>'
    ),
  });
  download(
    n.title + '.docx',
    file,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
}
