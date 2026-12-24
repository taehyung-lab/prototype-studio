import { useState } from 'react';
import {
  documentTypes,
  readDocument,
  useRequestMaterials,
  type Material,
} from '@/features/workshop';
import { countMaterials, planMaterial, type DemoMaterial } from './materials';
import { uploadDataUrl, uploadPicture } from '../api/pictures';
import { readPlanFile } from './plan-file';

const pictureTypes = ['png', 'jpg', 'jpeg', 'webp'];
export const materialAccept = [...pictureTypes, ...documentTypes].map((x) => '.' + x).join(',');

async function readFile(file: File): Promise<DemoMaterial> {
  // 맥은 파일 이름의 자모를 나눠 준다.
  const name = file.name.normalize('NFC');
  const type = name.split('.').pop()?.toLowerCase() ?? '';
  if (pictureTypes.includes(type))
    return { type: 'picture', name, pictures: await uploadPicture(file) };
  if (type === 'json') {
    const { plan, unknown, history } = readPlanFile(await file.text());
    return planMaterial(plan, uploadDataUrl, [
      ...unknown.map((x) => '읽지 않은 내용: ' + x),
      ...(history ? ['변경 이력 ' + history + '건은 시연에 쓰지 않음'] : []),
    ]);
  }
  const { body, gaps, shell } = await readDocument(file);
  if (shell)
    return {
      type: 'text',
      name,
      body,
      unused: true,
      gaps: [
        '저장, 닫기 같은 프로그램의 화면 글자뿐이라 정리와 시연에 쓰지 않습니다. 내용이 있으면 원본(JSON·PDF 등)을 올리거나 글을 회의 요약에 붙여 주세요',
      ],
    };
  return { type: 'text', name, body, ...(gaps && { gaps }) };
}
/** 링크에서 읽은 자료. 읽지 못했으면 undefined다. */
async function fromLink({ name, link, image, body, gaps }: Material) {
  const rest = { name, ...(link && { link }), ...(gaps && { gaps }) };
  if (image) return { type: 'picture' as const, ...rest, pictures: await uploadDataUrl(image) };
  return body?.trim() ? { type: 'text' as const, ...rest, body } : undefined;
}
/** 자료에서 읽은 것을 한 줄로. 등록 전에 원본과 대조할 수 있게 수를 보인다. */
export function materialCounts(material: DemoMaterial) {
  if (material.type === 'text') return material.body.length.toLocaleString() + '자';
  const { screens, pictures, descriptions, questions, answers } = countMaterials([material]);
  return material.type === 'picture'
    ? '시안 1장'
    : `화면 ${screens} · 그림 ${pictures} · 설명 ${descriptions} · 질문 ${questions} · 답변 ${answers}`;
}

/** 등록할 자료를 모은다. round는 이 자료로 만들 회차이고, 노션에서 그 회차의 시연 전까지 읽는다. 파일은 고르는 즉시 읽어 결과를 보이고, 링크는 로그인된 브라우저로 읽는다. */
export function useMaterials(round = 1) {
  const [text, setText] = useState('');
  const [files, setFiles] = useState<DemoMaterial[]>([]);
  const [linked, setLinked] = useState<Material[]>([]);
  const [reading, setReading] = useState('');
  const [failed, setFailed] = useState<string[]>([]);
  const links = useRequestMaterials(setLinked, round, linked);
  async function addFiles(chosen: File[]) {
    setFailed([]);
    for (const file of chosen) {
      setReading(file.name);
      try {
        const material = await readFile(file);
        setFiles((prev) => [...prev, material]);
      } catch (e) {
        const reason = e instanceof Error ? e.message : '파일을 읽지 못했습니다.';
        setFailed((prev) => [...prev, file.name.normalize('NFC') + ' · ' + reason]);
      }
    }
    setReading('');
  }
  /** 보낼 자료. 링크로 읽은 그림은 이때 저장한다. */
  async function collect() {
    const read = await Promise.all(linked.map(fromLink));
    return [
      ...files,
      ...read.filter((x) => x !== undefined),
      ...(text.trim() ? [{ type: 'text' as const, name: '회의 요약', body: text.trim() }] : []),
    ];
  }
  function clear() {
    setText('');
    setFiles([]);
    setLinked([]);
    setFailed([]);
  }
  return {
    text,
    setText,
    files,
    removeFile: (at: number) => setFiles((prev) => prev.filter((_, i) => i !== at)),
    linked,
    removeLinked: (at: number) => setLinked((prev) => prev.filter((_, i) => i !== at)),
    addFiles,
    addLink: links.addLink,
    linkNotice: links.notice,
    reading: reading || (links.busy ? '링크' : ''),
    failed,
    /** 읽지 못한 링크. 빼거나 다시 읽기 전에는 보낼 수 없다. 빠진 채로 만들지 않기 위해서다. */
    unread: linked.filter((x) => !x.image && !x.body?.trim()).length,
    /** 시연보다 사전이나 목록일 가능성이 큰 긴 글. */
    long: [...files.filter((x) => x.type === 'text'), ...linked]
      .filter((x) => (x.body?.length ?? 0) > 100000)
      .map((x) => x.name),
    empty: !text.trim() && !files.length && !linked.length,
    collect,
    clear,
  };
}
export type Materials = ReturnType<typeof useMaterials>;
