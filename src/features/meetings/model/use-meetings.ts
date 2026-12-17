import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { FormRejection, useSaveForm } from '@boosterlab/web-kit/form';
import { useList } from '@boosterlab/web-kit/list';
import { useRecord } from '@boosterlab/web-kit/record';
import type { UrlSearch } from '@boosterlab/web-kit/search';
import { permissions } from './meeting-permissions';
import { accountQuery, meetingQuery, meetingsQuery, useRegisterMeeting } from '../api/meetings';
import { meetingSchema, type MeetingInput } from './meeting';
import { meetingSearch } from './meeting-search';

export function useMeetings(
  urlSearch: UrlSearch,
  navigate: (next: UrlSearch, options: { replace: boolean }) => void
) {
  const user = useQuery(accountQuery);
  const list = useList({
    definition: meetingSearch,
    urlSearch,
    navigate,
    progress: 'page',
    query: (criteria) => meetingsQuery(criteria.keyword, criteria.page),
    rowId: (m) => m.id,
  });
  return { list, access: permissions(user.isSuccess ? user.data.role : undefined) };
}
export function useMeeting(id: string) {
  return useRecord(meetingQuery(id), id, { progress: 'page' });
}
export function useNewMeeting() {
  const [source] = useState(() => ({
    id: crypto.randomUUID(),
    values: {
      title: '',
      meetingDate: new Date().toLocaleDateString('sv-SE'),
      notes: '',
      reference: '',
      link: '',
      file: { kind: 'empty' },
    } satisfies MeetingInput,
  }));
  const navigate = useNavigate();
  const create = useRegisterMeeting();
  return useSaveForm({
    source,
    schema: meetingSchema,
    progress: 'create',
    save: async (values: MeetingInput) => {
      const { file, ...fields } = values;
      const attachment = file.kind === 'selected' ? await readAttachment(file.file) : null;
      return create.mutateAsync({ ...fields, file: attachment, requestId: source.id });
    },
    onSaved: (result) =>
      navigate({ to: '/meetings/$meetingId', params: { meetingId: result.id }, replace: true }),
  });
}

async function readAttachment(file: File) {
  const invalidFile = new FormRejection([], '내용이 있는 UTF-8 텍스트 파일을 선택하세요.');
  const bytes = await file.arrayBuffer();
  let body: string;
  try {
    body = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw invalidFile;
  }
  if (!body.trim() || body.includes('\0')) throw invalidFile;
  return { name: file.name, body };
}
