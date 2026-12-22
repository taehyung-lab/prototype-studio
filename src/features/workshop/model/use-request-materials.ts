import { useState } from 'react';
import { readMaterialLink } from '../api/material-link';
import { importAttachment, type Related } from '../api/workspace';
import { guessKind, type Material, type Source } from './meeting';
import { compareWithKnown, contentKey, pageKey } from './source-identity';
import { readDocument } from './read-document';

/**
 * 시연 만들기·수정 요청에 자료 파일과 링크를 붙인다. 읽는 동안과 결과 안내를 함께 돌려준다.
 * 이미지(피그마에서 내보낸 시안, 피그마 링크에서 가져온 화면)는 긴 변 1600px JPEG로 줄여
 * 회의 저장 한도와 AI 요청 크기를 지킨다. 문서는 회의 등록과 같은 방식으로 본문을 꺼낸다.
 * 읽지 못한 피그마·노션 링크도 주소만 붙이고 안내(failed)를 남긴다. 파일을 읽지 못하면 붙이지 않는다.
 * known은 이미 등록했거나 붙인 자료다. 링크를 다시 읽어 내용이 같으면 건너뛰고, 바뀌었으면 새 자료로 더한다.
 * 기존 자료를 바꿔 쓰지 않으므로 저장된 근거 번호(S2:14)와 이전 시연본은 그대로다.
 * 붙인 자료는 그 요청에만 남고 회의 자료에는 넣지 않는다.
 */
const imageTypes = ['png', 'jpg', 'jpeg', 'webp'];
const documentTypes = ['txt', 'md', 'pdf', 'docx', 'xlsx', 'html', 'htm'];
export const materialAccept = [...imageTypes, ...documentTypes].map((ext) => '.' + ext).join(',');
const longestSide = 1600;
/** 추가를 누르지 않고 남겨 둔 주소를 처리한 결과. 남은 주소가 없으면 빈 문자열이다. */
export type PendingLink = '' | 'read' | 'invalid';
export const pendingLinkMessages = {
  read: '링크 칸에 남아 있던 주소를 먼저 읽었습니다. 아직 AI에 보내지 않았습니다. 읽은 자료를 확인하고 다시 눌러 주세요.',
  invalid: '링크 칸에 남은 주소를 읽을 수 없습니다. 주소를 고치거나 지운 뒤 다시 눌러 주세요.',
};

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
  return { ...(await readDocument(file)), kind: 'document' };
}

export function useRequestMaterials(
  change: (update: (prev: Material[]) => Material[]) => void,
  round = 1,
  known: (Source | Material)[] = []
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
      { target: retry ?? { link, name: '' }, parent: link, depth: retry?.depth ?? 0 },
    ];
    const seen = new Set<string>();
    let message = '',
      failures = 0,
      skipped = 0,
      updated = 0;
    const excluded: string[] = [];
    try {
      for (const { target, parent, depth } of queue) {
        const replaces = !!retry && target === retry;
        const url = target.link ?? parent;
        const page = new URL(url);
        if (!/^https?:$/.test(page.protocol)) throw Error('http 또는 https 주소를 넣어 주세요.');
        const key = target.file ?? pageKey(url);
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
            const read = await readMaterialLink(url, round, depth > 0);
            if (target === queue[0]!.target) message = read.notice;
            material = read.material;
            if (read.failed) throw Error();
            excluded.push(...(read.excluded ?? []));
            if (read.excluded?.length)
              material = {
                ...material,
                gaps: read.excluded.map((title) => '‘' + title + '’ 구획부터 제외'),
              };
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
          material.contentKey = contentKey(material.image ?? material.body ?? '');
          const { state, kind } = compareWithKnown(known, material);
          if (state === 'same') {
            skipped++;
            if (replaces) change((prev) => prev.filter((x) => x !== retry));
            continue;
          }
          if (state === 'changed') {
            updated++;
            // 바뀐 자료도 사용자가 전에 고른 종류를 이어 쓴다.
            material.sourceKind = kind ?? material.sourceKind;
          }
        } catch {
          failures++;
          material = {
            name: target.name || url,
            link: url,
            kind: 'link',
            file: target.file,
            depth,
          };
        }
        change((prev) =>
          replaces ? prev.map((x) => (x === retry ? material : x)) : [...prev, material]
        );
        setNotice({ text: seen.size + '개 확인 · ' + queue.length + '개 발견' });
      }
      const summary =
        seen.size > 1
          ? seen.size + '개 확인 · 읽지 못한 자료 ' + failures + '개'
          : skipped
            ? '이미 등록한 자료와 내용이 같아 추가하지 않았습니다.'
            : message || '자료를 다시 확인했습니다.';
      setNotice({
        text: [
          summary,
          seen.size > 1 && skipped && '내용이 같아 건너뛴 자료 ' + skipped + '개',
          updated && '이전과 달라져 새로 추가한 자료 ' + updated + '개',
          excluded.length && '‘' + excluded.join('’, ‘') + '’부터는 읽지 않았습니다',
        ]
          .filter(Boolean)
          .join(' · '),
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
