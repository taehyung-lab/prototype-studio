import { generate, sketch, summarize } from '../api/ai';
import { useEffect, useState, useRef } from 'react';
import { z } from 'zod';
import { useSaveForm, FormRejection } from '@boosterlab/web-kit/form';
import type { Agenda } from './ai-schema';
import {
  guessKind,
  makeMeeting,
  sourceKinds,
  type Material,
  type Meeting,
  type Source,
} from './meeting';
import { unresolvedPoints } from './decision';
import { prefersLayout } from './generation-input';
import { parseTeams } from './organize-minutes';
import { keyedPoints } from './requirements';
import { emptyDraft } from './revision';
import { useStoreMeeting } from './use-workshop';

/**
 * 회의 등록: 글 한 칸과 자료(파일·이미지·링크) 중 무엇이든 넣는다.
 * 기본은 'AI로 정리하기' → 빠른 초안(제목·방향·안건)을 '이렇게 정리할까요?' 창에서 고치고 확인 →
 * 회의 저장 → 확인한 안건을 기준으로 자세히 정리 → 첫 시연 생성 → 시연 화면.
 * 'AI 없이 등록'은 원문을 줄 단위로 정리해 바로 저장한다. 입력은 확인 전까지 임시 저장한다.
 */
const schema = z.object({
  title: z.string().max(160),
  date: z.iso.date('날짜를 YYYY-MM-DD로 입력하세요.'),
  notes: z.string().max(100000),
  notesKind: z.enum(sourceKinds),
  teams: z.string().max(2000),
});
export type Fields = z.infer<typeof schema>;
const key = 'studio:registration';
function draft(): { values: Fields; materials: Material[] } {
  const empty: Fields = {
    title: '',
    notes: '',
    date: new Date().toLocaleDateString('sv-SE'),
    notesKind: '회의록',
    teams: '',
  };
  const raw = localStorage.getItem(key);
  if (!raw) return { values: empty, materials: [] };
  const saved = JSON.parse(raw) as {
    values: Partial<Fields>;
    materials?: Material[];
    files?: Source[];
  };
  // 자료를 '파일' 목록으로 저장하던 이전 임시 저장본도 이어 쓴다.
  const files = (saved.files ?? []).map(
    (f): Material => ({ name: f.name, kind: 'document', body: f.body, sourceKind: f.kind })
  );
  return { values: { ...empty, ...saved.values }, materials: saved.materials ?? files };
}
/** 붙인 자료를 회의 자료(sources)로 바꾼다. 노션은 본문, 피그마는 화면 이미지, 그 밖의 링크는 주소만 남는다. */
export function materialSources(materials: Material[]): Source[] {
  return materials.map((m) => {
    const origin = {
      link: m.link,
      ...(m.file && { file: m.file }),
      ...(m.contentKey && { contentKey: m.contentKey }),
    };
    if (m.kind === 'image') return { name: m.name, body: '', image: m.image, ...origin };
    if (m.kind === 'link') return { name: new URL(m.link!).hostname, body: '', ...origin };
    if (m.link)
      return {
        ...origin,
        name: m.name + (m.edited ? ' · 편집본' : ''),
        body: m.body ?? '',
        kind: m.sourceKind ?? '기타',
      };
    return { name: m.name, body: m.body ?? '', kind: m.sourceKind ?? guessKind(m.name) };
  });
}
function collect(data: Fields, materials: Material[]) {
  const sources: Source[] = [];
  if (data.notes.trim())
    sources.push({ name: '회의 내용', body: data.notes, kind: data.notesKind });
  sources.push(...materialSources(materials));
  if (!sources.length)
    throw new FormRejection([], '회의 내용, 파일 또는 링크 중 하나를 넣어 주세요.');
  return sources.map((s) => ({ ...s, round: 1 }));
}
const reason = (e: unknown) =>
  e instanceof Error && !(e instanceof z.ZodError) ? e.message : '응답 형식을 확인하세요.';

/** AI 초안을 확인한 뒤 진행 단계. failed면 저장한 회의(id)에서 이어 간다. */
export type Progress =
  | { step: 'idle' | 'saving' | 'detail' | 'demo' }
  | { step: 'failed'; message: string; id?: string };
type Review = { data: Fields; sources: Source[]; agenda: Agenda };

export function useRegistration({
  created,
  demo,
}: {
  created: (id: string) => Promise<void>;
  demo: (id: string) => Promise<void>;
}) {
  const storeMeeting = useStoreMeeting();
  const saved = useRef(false);
  const [initial] = useState(draft);
  const [materials, setMaterials] = useState(initial.materials);
  const [warning, warn] = useState('');
  const [review, setReview] = useState<Review | null>(null);
  const [progress, setProgress] = useState<Progress>({ step: 'idle' });
  const [source] = useState(() => ({ id: 'new', values: initial.values }));
  function finish() {
    saved.current = true;
    localStorage.removeItem(key);
  }
  const editor = useSaveForm({
    source,
    schema,
    // 'AI로 정리하기': 저장하지 않고 초안만 만든다. 확인 창에서 고친 뒤 confirm이 저장한다.
    save: async (data: Fields): Promise<Review> => {
      const sources = collect(data, materials);
      try {
        return { data, sources, agenda: await sketch(sources, data.title, parseTeams(data.teams)) };
      } catch (e) {
        throw new FormRejection(
          [],
          (e instanceof Error && e.message === '본문 필요'
            ? '읽을 수 있는 내용이 없습니다. 회의 내용이나 문서·이미지를 넣어 주세요.'
            : 'AI 초안을 만들지 못했습니다. ' + reason(e)) + ' AI 없이 등록할 수도 있습니다.'
        );
      }
    },
    onSaved: (result: Review) => {
      setProgress({ step: 'idle' });
      setReview(result);
    },
    secondary: {
      schema,
      save: async (data: Fields) => {
        const meeting = {
          ...makeMeeting(data.title, data.date, collect(data, materials)),
          teams: parseTeams(data.teams),
        };
        try {
          return await storeMeeting(meeting);
        } catch (e) {
          throw new FormRejection([], e instanceof Error ? e.message : '저장하지 못했습니다.');
        }
      },
      onSaved: async (m: Meeting) => {
        finish();
        await created(m.id);
      },
    },
  });
  const store = editor.form.store;
  useEffect(() => {
    function saveDraft() {
      if (saved.current) return;
      try {
        localStorage.setItem(key, JSON.stringify({ values: store.state.values, materials }));
      } catch {
        warn('임시 저장에 실패했습니다. 이미지 자료가 크면 다시 붙여야 할 수 있습니다.');
      }
    }
    saveDraft();
    const subscription = store.subscribe(saveDraft);
    return () => subscription.unsubscribe();
  }, [store, materials]);

  /** 확인한 초안으로 회의를 저장하고, 자세히 정리한 뒤 첫 시연까지 만든다. 실패하면 저장한 회의에서 이어 간다. */
  async function confirm(agenda: Agenda) {
    if (!review) return;
    const { data, sources } = review;
    setProgress({ step: 'saving' });
    let m: Meeting;
    try {
      const base = makeMeeting(agenda.title, data.date, sources);
      m = await storeMeeting({
        ...base,
        teams: parseTeams(data.teams),
        summary: agenda.summary,
        points: keyedPoints(
          agenda.items.map((i) => i.text),
          []
        ).map((p, i) => ({ ...p, status: agenda.items[i]!.status, scope: agenda.items[i]!.scope })),
        ai: true,
      });
      finish();
    } catch (e) {
      setProgress({ step: 'failed', message: '회의를 저장하지 못했습니다. ' + reason(e) });
      return;
    }
    setProgress({ step: 'detail' });
    try {
      m = await storeMeeting(await summarize(m, agenda.title, true));
    } catch (e) {
      setProgress({
        step: 'failed',
        id: m.id,
        message: '자세한 정리에 실패했습니다. 확인한 초안으로 회의를 저장했습니다. ' + reason(e),
      });
      return;
    }
    const open = unresolvedPoints(m.points).length;
    if (open) {
      setProgress({
        step: 'failed',
        id: m.id,
        message:
          '충돌하거나 달라진 항목 ' +
          open +
          '건을 확인해야 합니다. 회의 조회에서 제안과 근거를 보고 선택하면 시연을 만들 수 있습니다.',
      });
      return;
    }
    setProgress({ step: 'demo' });
    try {
      const v = await generate(m, emptyDraft, prefersLayout(m));
      m = await storeMeeting({ ...m, versions: [v] });
    } catch (e) {
      setProgress({
        step: 'failed',
        id: m.id,
        message: '시연을 만들지 못했습니다. 정리한 회의는 저장했습니다. ' + reason(e),
      });
      return;
    }
    await demo(m.id);
  }
  return {
    editor,
    materials,
    setMaterials,
    warning,
    review,
    progress,
    confirm,
    /** 초안 창을 닫고 입력으로 돌아간다. 자세한 정리가 실패해 저장한 회의가 있으면 회의 조회로 간다. */
    closeReview: () => {
      setReview(null);
      setProgress({ step: 'idle' });
    },
    openMeeting: (id: string) => created(id),
  };
}
