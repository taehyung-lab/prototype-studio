import { useState } from 'react';
import { readMaterialLink } from '../api/material-link';
import { importAttachment, type Related } from '../api/workspace';
import { guessKind, type Material } from './meeting';
import { readDocument } from './read-document';

/**
 * 시연 만들기·수정 요청에 자료 파일과 링크를 붙인다. 읽는 동안과 결과 안내를 함께 돌려준다.
 * 이미지(피그마에서 내보낸 시안, 피그마 링크에서 가져온 화면)는 긴 변 1600px JPEG로 줄여
 * 회의 저장 한도와 AI 요청 크기를 지킨다. 문서는 회의 등록과 같은 방식으로 본문을 꺼낸다.
 * 읽지 못한 피그마·노션 링크도 주소만 붙이고 안내(failed)를 남긴다. 파일을 읽지 못하면 붙이지 않는다.
 * 붙인 자료는 그 요청에만 남고 회의 자료에는 넣지 않는다.
 */
const imageTypes = ['png', 'jpg', 'jpeg', 'webp'];
const documentTypes = ['txt', 'md', 'pdf', 'docx', 'xlsx', 'html', 'htm'];
export const materialAccept = [...imageTypes, ...documentTypes].map((ext) => '.' + ext).join(',');
const longestSide = 1600;

async function shrinkImage(image: Blob) {
  const bitmap = await createImageBitmap(image);
  const scale = Math.min(1, longestSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d')!;
  // 투명한 시안은 흰 바탕으로 둔다(JPEG에는 투명도가 없다).
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.9);
}

async function readMaterialFile(file: File): Promise<Material> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (imageTypes.includes(ext)) {
    if (file.size > 20000000) throw Error(file.name + ' · 이미지는 최대 20MB입니다.');
    try {
      return { name: file.name, kind: 'image', image: await shrinkImage(file) };
    } catch {
      throw Error(file.name + ' · 이미지를 열지 못했습니다. PNG나 JPG로 다시 내보내 주세요.');
    }
  }
  if (!documentTypes.includes(ext))
    throw Error(
      file.name + ' · PNG, JPG, WEBP 이미지나 TXT, MD, PDF, DOCX, XLSX, HTML 파일을 선택하세요.'
    );
  const { name, body } = await readDocument(file);
  return { name, kind: 'document', body };
}

export function useRequestMaterials(
  change: (update: (prev: Material[]) => Material[]) => void,
  round = 1
) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; failed?: boolean }>();
  async function add(
    read: () => Promise<{ material: Material; notice?: string; failed?: boolean }>
  ) {
    setBusy(true);
    setNotice(undefined);
    try {
      const { material, notice, failed } = await read();
      change((prev) => [...prev, material]);
      if (notice) setNotice({ text: notice, failed });
      return true;
    } catch (e) {
      setNotice({ text: e instanceof Error ? e.message : '자료를 읽지 못했습니다.', failed: true });
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function addFiles(files: File[]) {
    for (const file of files) await add(async () => ({ material: await readMaterialFile(file) }));
  }

  async function addLink(link: string, retry?: Material) {
    setBusy(true);
    setNotice(undefined);
    const queue: { target: Related; parent: string; depth: number }[] = [
      { target: retry ?? { link, name: '' }, parent: link, depth: 0 },
    ];
    const seen = new Set<string>();
    let message = '',
      failures = 0;
    try {
      for (const { target, parent, depth } of queue) {
        const url = target.link ?? parent;
        const page = new URL(url);
        if (!/^https?:$/.test(page.protocol)) throw Error('http 또는 https 주소를 넣어 주세요.');
        const key =
          target.file ??
          (page.hostname.includes('notion.')
            ? (page.searchParams.get('p') ?? page.pathname.replaceAll('-', '').slice(-32))
            : url);
        if (seen.has(key)) continue;
        seen.add(key);
        let material: Material;
        try {
          if (seen.size > 40) throw Error();
          if (target.file) {
            const { bytes } = await importAttachment(url, target.file);
            const data = Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0));
            material = {
              ...(await readMaterialFile(new File([data], target.name))),
              link: url,
              file: target.file,
              sourceKind: guessKind(target.name),
            };
          } else {
            const read = await readMaterialLink(url, round);
            if (!depth) message = read.notice;
            material = read.material;
            if (read.failed) throw Error();
            if (target.name)
              material = { ...material, name: target.name, sourceKind: guessKind(target.name) };
            if (material.image)
              material.image = await shrinkImage(await (await fetch(material.image)).blob());
            for (const child of read.links ?? []) {
              if (
                depth > 0 &&
                !child.file &&
                !child.link?.includes('figma.com/') &&
                (depth >= 2 || !/회의록|기획|합의서|Q&A|정책|요청서|워크숍/.test(child.name))
              )
                continue;
              queue.push({ target: child, parent: url, depth: depth + 1 });
            }
          }
        } catch {
          failures++;
          material = { name: target.name || url, link: url, kind: 'link', file: target.file };
        }
        change((prev) =>
          retry && depth === 0 ? prev.map((x) => (x === retry ? material : x)) : [...prev, material]
        );
        setNotice({ text: seen.size + '개 확인 · ' + queue.length + '개 발견' });
      }
      setNotice({
        text:
          seen.size === 1
            ? message || '자료를 다시 확인했습니다.'
            : seen.size + '개 확인 · 읽지 못한 자료 ' + failures + '개',
        failed: failures > 0,
      });
      return true;
    } catch {
      setNotice({ text: 'http 또는 https 주소를 넣어 주세요.', failed: true });
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, notice, addFiles, addLink };
}
