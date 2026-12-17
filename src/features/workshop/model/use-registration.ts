import { useEffect, useState, useRef } from 'react';
import { z } from 'zod';
import { useSaveForm, FormRejection } from '@boosterlab/web-kit/form';
import { makeMeeting, type Source } from './meeting';
import { useStoreMeeting } from './use-workshop';

const schema = z.object({
  title: z.string().max(160),
  date: z.iso.date('날짜를 YYYY-MM-DD로 입력하세요.'),
  notes: z.string().max(100000),
  reference: z.string().max(100000),
  links: z.string(),
});
export type Fields = z.infer<typeof schema>;
const key = 'studio:registration';
function draft(): { values: Fields; files: Source[] } {
  const raw = localStorage.getItem(key);
  return raw
    ? JSON.parse(raw)
    : {
        values: {
          title: '',
          notes: '',
          date: new Date().toLocaleDateString('sv-SE'),
          links: '',
          reference: '',
        },
        files: [],
      };
}
export function useRegistration(created: (id: string) => Promise<void>) {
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
      if (data.notes.trim()) sources.push({ name: '회의 내용', body: data.notes });
      if (data.reference.trim()) sources.push({ name: '참고 문서 본문', body: data.reference });
      sources.push(...files);
      if (!sources.length || reading)
        throw new FormRejection(
          [],
          reading
            ? '파일을 읽고 있습니다.'
            : '회의 내용이나 참고 문서 본문, 파일을 추가하세요. 링크만으로는 정리할 수 없습니다.'
        );
      for (const link of data.links
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)) {
        if (!z.url({ protocol: /^https?$/ }).safeParse(link).success)
          throw new FormRejection([], 'http 또는 https 주소를 한 줄에 하나씩 입력하세요.');
        sources.push({ name: new URL(link).hostname, link, body: '' });
      }
      try {
        return await storeMeeting(makeMeeting(data.title, data.date, sources));
      } catch {
        throw new FormRejection([], '저장하지 못했습니다. 브라우저 저장 공간을 확인하세요.');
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
      const additions = await Promise.all(
        input.map(async (file) => {
          if (!/\.(txt|md)$/i.test(file.name) || file.size > 100000) throw Error();
          const body = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
          if (!body.trim() || body.includes('\0')) throw Error();
          return { name: file.name, body };
        })
      );
      changeFiles([...files, ...additions]);
    } catch {
      warn('내용이 있는 UTF-8 TXT 또는 MD 파일을 선택하세요. 파일당 최대 100KB입니다.');
    } finally {
      setReading(false);
    }
  }
  return { editor, files, changeFiles, warning, reading, attach, initial };
}
