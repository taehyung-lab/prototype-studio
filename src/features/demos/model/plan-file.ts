import { z } from 'zod';

/**
 * 기획안 JSON(기획 → 화면 → 설명·질문 → 답변)을 읽는다. 정해진 양식만 받는다.
 * 있어야 할 항목이 없거나 형식이 다르면 지원하지 않는다고 알리고, 처음 보는 항목은 unknown으로 돌려준다.
 * 편집 도구 설정과 접속 토큰은 읽지 않으며, 변경 이력은 수만 센다.
 */
const answer = z.object({
  id: z.string(),
  content: z.string(),
  imageUrl: z.string(),
  author: z.string(),
  createdAt: z.string(),
  editedAt: z.string().nullable(),
  isAccepted: z.boolean(),
});
const question = z.object({
  id: z.string(),
  role: z.string(),
  pinX: z.number().nullable(),
  pinY: z.number().nullable(),
  area: z.unknown(),
  title: z.string(),
  content: z.string(),
  imageUrl: z.string(),
  status: z.string(),
  author: z.string(),
  createdAt: z.string(),
  editedAt: z.string().nullable(),
  answers: z.array(answer),
});
const description = z.object({
  id: z.string(),
  num: z.number(),
  title: z.string(),
  content: z.string(),
  versionLabel: z.string(),
  labelPos: z.unknown(),
  author: z.string(),
  createdAt: z.string(),
  editedAt: z.string().nullable(),
});
const image = z.object({
  id: z.string(),
  name: z.string(),
  src: z.string(),
  figmaUrl: z.string(),
  descriptions: z.array(description),
  questions: z.array(question),
});
const spec = z.object({
  id: z.string(),
  code: z.string(),
  group: z.string(),
  title: z.string(),
  status: z.string(),
  currentVersionLabel: z.string(),
  figmaUrl: z.string(),
  policySummary: z.string(),
  updatedAt: z.string(),
  images: z.array(image),
  comments: z.array(z.unknown()),
  versions: z.array(z.unknown()),
  statusLogs: z.array(z.unknown()),
});
const file = z.object({ docTitle: z.string(), specs: z.array(spec).min(1) });
/** 시연과 상관없는 편집 도구의 설정. 처음 보는 항목이 아니므로 알리지 않는다. */
const settings =
  'defaultAuthor defaultRole figmaToken globalLocked lockSpecAddAndDescEdit appView groups selectedSpecId selectedQuestionId selectedDescId activeTab markerMode pendingPin pendingArea pendingDescLabel'.split(
    ' '
  );

export type PlanFile = z.infer<typeof file>;
export type PlanImage = PlanFile['specs'][number]['images'][number];
export type PlanRead = {
  plan: PlanFile;
  /** 처음 보는 항목이나 읽지 않는 내용. 조용히 버리지 않고 등록 화면에 보인다. */
  unknown: string[];
  history: number;
};
export class PlanFormatError extends Error {}

const at = (path: PropertyKey[]) =>
  path.map((x) => (typeof x === 'number' ? '[' + (x + 1) + ']' : String(x))).join('.');

export function readPlanFile(text: string): PlanRead {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new PlanFormatError('JSON을 읽을 수 없습니다. 파일이 잘렸거나 깨졌습니다.');
  }
  const parsed = file.safeParse(raw);
  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    throw new PlanFormatError(
      '지원하지 않는 JSON 양식입니다. ' +
        (issue!.path.length ? at(issue!.path) + ' 항목이 없거나 형식이 다릅니다.' : '') +
        ' 기획안 도구에서 내보낸 JSON만 등록할 수 있습니다.'
    );
  }
  const unknown = new Set<string>();
  const compare = (value: unknown, shape: z.ZodType, path: string) => {
    if (shape instanceof z.ZodArray)
      for (const x of value as unknown[]) compare(x, shape.element as z.ZodType, path + '[]');
    if (!(shape instanceof z.ZodObject)) return;
    for (const [key, x] of Object.entries(value as object)) {
      const known = (shape.shape as Record<string, z.ZodType>)[key];
      const name = path ? path + '.' + key : key;
      if (known) compare(x, known, name);
      else if (path || !settings.includes(key)) unknown.add('처음 보는 항목 ' + name);
    }
  };
  compare(raw, file, '');
  const plan = parsed.data;
  for (const s of plan.specs)
    for (const key of ['comments', 'versions'] as const)
      if (s[key].length) unknown.add(s.title + ' · ' + key + ' ' + s[key].length + '건');
  return {
    plan,
    unknown: [...unknown],
    history: plan.specs.reduce((n, s) => n + s.statusLogs.length, 0),
  };
}
