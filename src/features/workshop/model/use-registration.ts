import { importNotion } from '../api/workspace';
import { summarize } from '../api/ai';
import { readDocument } from './read-document';
import { useEffect, useState, useRef } from 'react';
import { z } from 'zod';
import { useSaveForm, FormRejection } from '@boosterlab/web-kit/form';
import { guessKind, makeMeeting, sourceKinds, type Meeting, type Source } from './meeting';
import { parseTeams } from './organize-minutes';
import { useStoreMeeting } from './use-workshop';

async function fingerprint(body: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
}
const schema = z.object({
  title: z.string().max(160),
  date: z.iso.date('날짜를 YYYY-MM-DD로 입력하세요.'),
  notes: z.string().max(100000),
  reference: z.string().max(100000),
  notesKind: z.enum(sourceKinds),
  referenceKind: z.enum(sourceKinds),
  teams: z.string().max(2000),
  links: z.string(),
  notion: z.object({ url: z.string(), digest: z.string() }).optional(),
});
export type Fields = z.infer<typeof schema>;
const key = 'studio:registration';
function draft(): { values: Fields; files: Source[] } {
  const raw = localStorage.getItem(key);
  // 자료 종류와 참석 팀을 넣기 전의 임시 저장본도 그대로 이어 쓴다.
  return raw
    ? (({ values, files }) => ({
        values: { notesKind: '회의록', referenceKind: '기타', teams: '', ...values },
        files,
      }))(JSON.parse(raw))
    : {
        values: {
          title: '',
          notes: '',
          date: new Date().toLocaleDateString('sv-SE'),
          links: '',
          reference: '',
          notesKind: '회의록',
          referenceKind: '기타',
          teams: '',
        },
        files: [],
      };
}
export function useRegistration(created: (id: string) => Promise<void>) {
  const [ai, setAI] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const storeMeeting = useStoreMeeting();
  const saved = useRef(false);
  const [initial] = useState(draft);
  const [files, setFiles] = useState(initial.files);
  const [warning, warn] = useState('');
  const [reading, setReading] = useState(false);
  const [source] = useState(() => ({ id: 'new', values: initial.values }));
  const editor = useSaveForm({
    source,
    schema,
    save: async (data: Fields) => {
      const sources: Source[] = [];
      if (data.notes.trim())
        sources.push({ name: '회의 내용', body: data.notes, kind: data.notesKind, round: 1 });
      const notion = data.notion;
      const reference: Source = {
        name: '참고 문서 본문',
        body: data.reference,
        kind: data.referenceKind,
        round: 1,
      };
      if (data.reference.trim()) sources.push(reference);
      sources.push(...files.map((f) => ({ ...f, round: 1 })));
      for (const link of data.links
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)) {
        if (!z.url({ protocol: /^https?$/ }).safeParse(link).success)
          throw new FormRejection([], 'http 또는 https 주소를 한 줄에 하나씩 입력하세요.');
        if (notion?.url === link && data.reference.trim()) {
          reference.name =
            notion.digest === (await fingerprint(data.reference))
              ? 'Notion 본문'
              : 'Notion 본문 · 편집본';
          reference.link = link;
          continue;
        }
        sources.push({ name: new URL(link).hostname, link, body: '' });
      }
      if (reading || !sources.length)
        throw new FormRejection(
          [],
          reading ? '파일을 읽고 있습니다.' : '회의 내용, 문서 또는 링크 중 하나를 추가하세요.'
        );
      let meeting: Meeting = {
        ...makeMeeting(data.title, data.date, sources),
        teams: parseTeams(data.teams),
      };
      if (ai) {
        if (!sources.some((s) => s.body.trim()))
          throw new FormRejection([], 'AI 정리에는 회의 내용 또는 문서 본문이 필요합니다.');
        setSummarizing(true);
        try {
          meeting = await summarize(meeting, data.title);
        } catch (e) {
          throw new FormRejection(
            [],
            'AI 정리에 실패했습니다. ' +
              (e instanceof Error && !(e instanceof z.ZodError)
                ? e.message
                : '응답 형식을 확인하세요.') +
              ' AI 선택을 해제해 원문을 등록할 수도 있습니다.'
          );
        } finally {
          setSummarizing(false);
        }
      }
      try {
        return await storeMeeting(meeting);
      } catch (e) {
        throw new FormRejection([], e instanceof Error ? e.message : '저장하지 못했습니다.');
      }
    },
    onSaved: async (m) => {
      saved.current = true;
      localStorage.removeItem(key);
      await created(m.id);
    },
  });
  const store = editor.form.store;
  useEffect(() => {
    function saveDraft() {
      if (saved.current) return;
      try {
        localStorage.setItem(key, JSON.stringify({ values: store.state.values, files }));
      } catch {
        warn('임시 저장에 실패했습니다. 브라우저 저장 공간을 확인하세요.');
      }
    }
    const subscription = store.subscribe(saveDraft);
    return () => subscription.unsubscribe();
  }, [store, files]);
  function changeFiles(next: Source[]) {
    setFiles(next);
    try {
      localStorage.setItem(key, JSON.stringify({ values: store.state.values, files: next }));
    } catch {
      warn('파일을 임시 저장하지 못했습니다.');
    }
  }
  async function attach(input: File[]) {
    setReading(true);
    warn('');
    try {
      const additions: Source[] = [];
      const errors: string[] = [];
      for (const file of input) {
        try {
          additions.push({ ...(await readDocument(file)), kind: guessKind(file.name) });
        } catch (e) {
          errors.push(e instanceof Error ? e.message : file.name + ' 읽기 실패');
        }
      }
      if (additions.length) changeFiles([...files, ...additions]);
      if (errors.length) warn(errors.join(' '));
    } finally {
      setReading(false);
    }
  }
  const [importing, setImporting] = useState(false);
  const [imported, mark] = useState('');
  async function readLink() {
    const links = store.state.values.links
      .split('\n')
      .map((s) => s.trim())
      .filter((s) => /^https:\/\/((www|app)\.)?notion\.(so|com)\//i.test(s));
    warn('');
    if (links.length !== 1) {
      warn('노션 페이지 주소를 한 개만 입력하세요.');
      return;
    }
    const url = links[0]!;
    setImporting(true);
    try {
      const { body } = await importNotion(url);
      const digest = await fingerprint(body);
      const before = store.state.values.reference;
      if (!body || before.length + body.length + 2 > 100000) throw Error();
      editor.form.setFieldValue('notion', { url, digest });
      editor.form.setFieldValue('reference', [before, body].filter(Boolean).join('\n\n'));
      mark('노션에서 본문을 가져왔습니다. AI 정리 전에 아래 내용을 검토하세요.');
    } catch {
      warn(
        '본문을 가져오지 못했습니다. Ego 로그인과 페이지 접근 권한을 확인하거나 본문을 붙여 넣으세요.'
      );
    } finally {
      setImporting(false);
    }
  }
  return {
    readLink,
    importing,
    imported,
    ai,
    setAI,
    summarizing,
    editor,
    files,
    changeFiles,
    warning,
    reading,
    attach,
  };
}
