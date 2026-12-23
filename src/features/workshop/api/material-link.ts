import type { Material } from '../model/meeting';
import { importFigma, importNotion, type Related } from './workspace';

const figmaLink = /^https:\/\/(www\.)?figma\.com\/(design|file|proto|board)\//i;
const notionLink = /^https:\/\/((www|app)\.)?notion\.(so|com)\//i;

/** 링크를 자료로 만든다(이미지 축소는 use-request-materials가 맡는다). 피그마는 화면 이미지, 노션은 본문을 읽고, 읽지 못하거나 다른 주소면 주소만 남긴다. */
export async function readMaterialLink(
  raw: string,
  round = 1,
  child = false
): Promise<{
  material: Material;
  notice: string;
  failed?: boolean;
  links?: Related[];
  excluded?: string[];
  pictures?: number;
}> {
  const link = raw.trim();
  if (!/^https?:\/\//i.test(link) || !URL.canParse(link))
    throw Error('http 또는 https 주소를 넣어 주세요.');
  const onlyLink: Material = { name: link, kind: 'link', link };
  if (figmaLink.test(link)) {
    try {
      const { image } = await importFigma(link);
      return {
        material: { name: link, kind: 'image', image, link },
        notice: '피그마 화면을 이미지로 가져왔습니다.',
      };
    } catch {
      return {
        material: onlyLink,
        notice:
          '피그마 화면을 읽지 못해 링크만 남겼습니다. 피그마에서 PNG로 내보내 자료 파일로 올려 주세요.',
        failed: true,
      };
    }
  }
  if (notionLink.test(link)) {
    try {
      const { body, links, excluded, pictures } = await importNotion(link, round, child);
      return {
        material: { name: 'Notion 본문', kind: 'document', body, link },
        links,
        excluded,
        pictures,
        notice: '노션 본문을 가져왔습니다.',
      };
    } catch {
      return {
        material: onlyLink,
        notice: '노션 본문을 읽지 못해 링크만 남겼습니다. 본문을 파일로 올려 주세요.',
        failed: true,
      };
    }
  }
  return { material: onlyLink, notice: 'AI에는 주소만 전달합니다. 내용은 파일로 올려 주세요.' };
}
