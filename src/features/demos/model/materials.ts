import type { PlanFile } from './plan-file';

/**
 * 등록한 자료. 그림은 따로 저장하고 그 이름만 둔다. 긴 그림은 위에서부터 나눈 조각의 이름이 순서대로 있다.
 * plan은 기획안 JSON의 화면 구조를 그대로 두고, text는 글(노션·문서·요약글), picture는 시안 한 장이다.
 */
export type PlanScreen = {
  name: string;
  link?: string;
  pictures: string[];
  descriptions: { title: string; content: string }[];
  questions: {
    role: string;
    closed: boolean;
    pin?: { x: number; y: number };
    title: string;
    content: string;
    pictures: string[];
    answers: { content: string; accepted: boolean; pictures: string[] }[];
  }[];
};
export type DemoMaterial =
  | {
      type: 'plan';
      name: string;
      specs: { group: string; title: string; policy: string; screens: PlanScreen[] }[];
      gaps?: string[];
    }
  | {
      type: 'text';
      name: string;
      link?: string;
      body: string;
      gaps?: string[];
      /** 저장, 닫기 같은 프로그램의 화면 글자뿐이라 정리와 시연에 쓰지 않는다. */
      unused?: true;
    }
  | { type: 'picture'; name: string; link?: string; pictures: string[]; gaps?: string[] };

/** 그림을 저장하면서 기획안 JSON을 자료로 바꾼다. save는 그림 하나를 저장하고 조각 이름을 준다. */
export async function planMaterial(
  plan: PlanFile,
  save: (dataUrl: string) => Promise<string[]>,
  gaps: string[] = []
): Promise<DemoMaterial> {
  const picture = (src: string) => (src ? save(src) : Promise.resolve([]));
  const specs = [];
  for (const s of plan.specs) {
    const screens: PlanScreen[] = [];
    for (const im of s.images) {
      const questions = [];
      for (const q of im.questions) {
        const answers = [];
        for (const a of q.answers)
          answers.push({
            content: a.content,
            accepted: a.isAccepted,
            pictures: await picture(a.imageUrl),
          });
        questions.push({
          role: q.role,
          closed: q.status === 'RESOLVED',
          ...(q.pinX !== null && q.pinY !== null && { pin: { x: q.pinX, y: q.pinY } }),
          title: q.title,
          content: q.content,
          pictures: await picture(q.imageUrl),
          answers,
        });
      }
      screens.push({
        name: im.name.replace(/\.\w+$/, ''),
        ...(im.figmaUrl && { link: im.figmaUrl }),
        pictures: await picture(im.src),
        descriptions: im.descriptions.map(({ title, content }) => ({ title, content })),
        questions,
      });
    }
    specs.push({ group: s.group, title: s.title, policy: s.policySummary, screens });
  }
  return { type: 'plan', name: plan.docTitle, specs, ...(gaps.length && { gaps }) };
}

/** 원본에서 센 수. 등록 화면에 보이고, 만든 뒤 연결된 수와 대조한다. */
export function countMaterials(materials: DemoMaterial[]) {
  const count = { screens: 0, pictures: 0, descriptions: 0, questions: 0, answers: 0, texts: 0 };
  for (const m of materials) {
    if (m.type === 'text') count.texts++;
    if (m.type === 'picture') {
      count.screens++;
      count.pictures++;
    }
    if (m.type !== 'plan') continue;
    for (const s of m.specs.flatMap((x) => x.screens)) {
      count.screens++;
      count.pictures += +!!s.pictures.length;
      count.descriptions += s.descriptions.length;
      count.questions += s.questions.length;
      for (const q of s.questions) {
        count.pictures += +!!q.pictures.length;
        count.answers += q.answers.length;
        count.pictures += q.answers.filter((a) => a.pictures.length).length;
      }
    }
  }
  return count;
}

/** AI 한 번에 맡길 묶음. refs와 screens가 '빠짐없이'를 확인하는 기준 목록이다. */
export type Unit = {
  id: string;
  product: string;
  text: string;
  /** 정리글이 모두 다뤄야 하는 설명·질문·글의 번호. */
  refs: string[];
  /** 번호 → 자료의 글 그대로와, 질문이면 물은 쪽의 역할. */
  originals: Record<string, { text: string; role?: string }>;
  /** 어느 시연 화면에든 들어가야 하는 시안. */
  screens: { id: string; label: string; pictures: string[] }[];
  /** 보낼 그림과 그 그림이 붙은 번호. */
  pictures: { of: string; name: string }[];
};
const maxPictures = 24;
const maxText = 16000;
const letters = 'abcdefghijklmnopqrstuvwxyz';
/** a, b, … z, aa, ab … 자료마다 다른 머리글자. */
const letter = (i: number): string =>
  (i < 26 ? '' : letter(Math.floor(i / 26) - 1)) + letters[i % 26];

/** 글을 빈 줄에서 나누고, 긴 문단은 줄 단위로 다시 나눈다. 빈 줄 말고는 버리는 것이 없다. */
export function paragraphs(body: string, longest = 700) {
  const blocks: string[] = [];
  let now = '';
  const close = () => {
    if (now) blocks.push(now);
    now = '';
  };
  for (const raw of body.split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      close();
      continue;
    }
    if (now && now.length + line.length > longest) close();
    now += (now ? '\n' : '') + line;
  }
  close();
  return blocks;
}

/** 자료를 번호가 붙은 묶음으로 나눈다. from은 이 회차 전에 이미 등록한 자료 수라, 번호가 겹치지 않는다. */
export function toUnits(materials: DemoMaterial[], from = 0): Unit[] {
  const units: Unit[] = [];
  materials.forEach((m, i) => {
    const mark = letter(from + i);
    let unit: Unit | undefined;
    const add = (part: Omit<Unit, 'id' | 'product'>) => {
      if (
        !unit ||
        unit.pictures.length + part.pictures.length > maxPictures ||
        unit.text.length + part.text.length > maxText
      ) {
        unit = {
          id: mark + (units.filter((u) => u.id.startsWith(mark)).length + 1),
          product: m.name,
          text: '',
          refs: [],
          originals: {},
          screens: [],
          pictures: [],
        };
        units.push(unit);
      }
      unit.text += (unit.text ? '\n' : '') + part.text;
      unit.refs.push(...part.refs);
      Object.assign(unit.originals, part.originals);
      unit.screens.push(...part.screens);
      unit.pictures.push(...part.pictures);
    };
    if (m.type === 'text') {
      if (m.unused) return;
      paragraphs(m.body).forEach((block, n) => {
        const ref = mark + 'p' + (n + 1);
        add({
          text: '- [' + ref + '] ' + block,
          refs: [ref],
          originals: { [ref]: { text: block } },
          screens: [],
          pictures: [],
        });
      });
      return;
    }
    if (m.type === 'picture') {
      const id = mark + 's1';
      add({
        text: '## 시안 ' + id + ' · ' + m.name,
        refs: [],
        originals: {},
        screens: [{ id, label: m.name, pictures: m.pictures }],
        pictures: m.pictures.map((name) => ({ of: id, name })),
      });
      return;
    }
    m.specs.forEach((s, si) => {
      // 기획마다 새 묶음이다. 한 메뉴를 고칠 때 다른 메뉴의 코드를 건드리지 않는다.
      unit = undefined;
      s.screens.forEach((x, xi) => {
        const id = mark + (si + 1) + 'i' + (xi + 1);
        const refs: string[] = [];
        const originals: Unit['originals'] = {};
        const pictures = x.pictures.map((name) => ({ of: id, name }));
        const lines: string[] = [];
        if (!xi)
          lines.push('# ' + s.group + ' > ' + s.title + (s.policy ? '\n정책: ' + s.policy : ''));
        lines.push('## 시안 ' + id + ' · ' + x.name);
        x.descriptions.forEach((d, n) => {
          const ref = id + 'd' + (n + 1);
          refs.push(ref);
          const text = '설명 ' + d.title + ': ' + d.content;
          originals[ref] = { text };
          lines.push(`- [${ref}] ${text}`);
        });
        x.questions.forEach((q, n) => {
          const ref = id + 'q' + (n + 1);
          refs.push(ref);
          const where = q.pin
            ? ', 시안의 가로 ' + Math.round(q.pin.x) + '% 세로 ' + Math.round(q.pin.y) + '%'
            : '';
          const said = [
            `질문(${q.role}, ${q.closed ? '종료' : '진행 중'}${where}) ${q.title}: ${q.content}`,
          ];
          pictures.push(...q.pictures.map((name) => ({ of: ref, name })));
          for (const a of q.answers) {
            said.push(
              '  - ' +
                (a.accepted ? '채택된 답변' : '답변') +
                (a.pictures.length ? '(첨부 그림 있음)' : '') +
                ': ' +
                a.content
            );
            pictures.push(...a.pictures.map((name) => ({ of: ref, name })));
          }
          originals[ref] = { text: said.join('\n'), ...(q.role && { role: q.role }) };
          lines.push(`- [${ref}] ${said.join('\n')}`);
        });
        add({
          text: lines.join('\n'),
          refs,
          originals,
          screens: [
            { id, label: s.group + ' > ' + s.title + ' > ' + x.name, pictures: x.pictures },
          ],
          pictures,
        });
      });
      // 시안이 없는 기획도 정책 글이 있으면 버리지 않는다.
      if (!s.screens.length) {
        const ref = mark + (si + 1) + 't';
        const text = `${s.group} > ${s.title}: ${s.policy || '시안과 설명이 아직 없음'}`;
        add({
          text: `- [${ref}] ${text}`,
          refs: [ref],
          originals: { [ref]: { text } },
          screens: [],
          pictures: [],
        });
      }
    });
  });
  return units;
}
