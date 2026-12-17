import { Allowed, PermissionProvider } from '@boosterlab/web-kit/permission';
import type { UrlSearch } from '@boosterlab/web-kit/search';
import { Plus } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import {
  ListProvider,
  ListResult,
  ResultTable,
  FilterPanel,
  FilterActions,
  TextFilter,
  Pagination,
  type ListColumn,
} from '@/shared/ui/web-kit/list';
import { useMeetings } from '../model/use-meetings';
import type { MeetingRow } from '../model/meeting';
import { MeetingStatus } from './MeetingStatus';

const columns: readonly ListColumn<MeetingRow>[] = [
  {
    key: 'title',
    header: '회의 제목',
    cell: (m) => <strong className="font-medium">{m.title}</strong>,
  },
  { key: 'meetingDate', header: '회의일', cell: (m) => m.meetingDate },
  { key: 'author', header: '등록자', cell: (m) => m.author },
  { key: 'status', header: '팀별 정리', cell: (m) => <MeetingStatus status={m.status} /> },
];
export function MeetingListPage({
  urlSearch,
  navigate,
  onOpen,
  onCreate,
}: {
  urlSearch: UrlSearch;
  navigate: (next: UrlSearch, options: { replace: boolean }) => void;
  onOpen: (id: string) => void;
  onCreate: () => void;
}) {
  const { list, access } = useMeetings(urlSearch, navigate);
  return (
    <PermissionProvider access={access}>
      <div className="flex flex-col gap-5">
        <header className="flex items-center justify-between">
          <h1 className="text-xl font-semibold">회의 목록</h1>
          <Allowed check="create">
            <Button onClick={onCreate}>
              <Plus />
              회의 등록
            </Button>
          </Allowed>
        </header>
        <ListProvider
          model={list}
          messages={{
            empty: '등록된 회의가 없습니다.',
            noMatches: '검색 결과가 없습니다.',
            search: '검색',
            reset: '초기화',
          }}
        >
          <FilterPanel>
            <TextFilter name="keyword" label="회의 제목" />
            <FilterActions />
          </FilterPanel>
          <div>
            <p className="mb-3 text-sm font-medium">총 {list.total ?? 0}건</p>
            <ListResult>
              <ResultTable columns={columns} rowId={(m) => m.id} onOpen={(m) => onOpen(m.id)} />
            </ListResult>
          </div>
          <Pagination />
        </ListProvider>
      </div>
    </PermissionProvider>
  );
}
