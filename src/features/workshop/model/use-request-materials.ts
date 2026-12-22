import { useState } from 'react';
import { readMaterialLink } from '../api/material-link';
import type { Material } from './meeting';
import { readDocument } from './read-document';

/**
 * 시연 만들기·수정 요청에 자료 파일과 링크를 붙인다. 읽는 동안과 결과 안내를 함께 돌려준다.
 * 이미지(피그마에서 내보낸 시안, 피그마 링크에서 가져온 화면)는 긴 변 1600px JPEG로 줄여
 * 회의 저장 한도와 AI 요청 크기를 지킨다. 문서는 회의 등록과 같은 방식으로 본문을 꺼낸다.
 * 읽지 못한 피그마·노션 링크도 주소만 붙이고 안내(failed)를 남긴다. 파일을 읽지 못하면 붙이지 않는다.
 * 붙인 자료는 그 요청에만 남고 회의 자료에는 넣지 않는다.
 */
const imageTypes = ['png', 'jpg', 'jpeg', 'webp'];
const documentTypes = ['txt', 'md', 'pdf', 'docx', 'html', 'htm'];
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
      file.name + ' · PNG, JPG, WEBP 이미지나 TXT, MD, PDF, DOCX, HTML 파일을 선택하세요.'
    );
  const { name, body } = await readDocument(file);
  return { name, kind: 'document', body };
}

export function useRequestMaterials(change: (update: (prev: Material[]) => Material[]) => void) {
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
    for (const file of files)
      if (!(await add(async () => ({ material: await readMaterialFile(file) })))) return;
  }
  const addLink = (link: string) =>
    add(async () => {
      const read = await readMaterialLink(link);
      const { image } = read.material;
      if (!image) return read;
      try {
        const small = await shrinkImage(await (await fetch(image)).blob());
        return { ...read, material: { ...read.material, image: small } };
      } catch {
        // 가져온 화면을 열지 못하면 주소만 남긴다.
        const { link: url = link } = read.material;
        return {
          material: { name: url, kind: 'link' as const, link: url },
          notice:
            '가져온 화면을 열지 못해 링크만 남겼습니다. PNG로 내보내 자료 파일로 올려 주세요.',
          failed: true,
        };
      }
    });
  return { busy, notice, addFiles, addLink };
}
