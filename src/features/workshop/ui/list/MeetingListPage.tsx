import type { UrlSearch } from '@boosterlab/web-kit/search';
import { Plus, ArrowUpRight } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import {
  ListProvider,
  ListResult,
  ResultTable,
  FilterPanel,
  TextFilter,
  ChoiceFilter,
  FilterActions,
  Pagination,
  type ListColumn,
} from '@/shared/ui/web-kit/list';
import { useMeetings } from '../../model/use-workshop';
import { type Meeting, status } from '../../model/meeting';
import { WorkshopLayout } from '../WorkshopLayout';

export function MeetingListPage({
  search,
  navigate,
  open,
  create,
}: {
  search: UrlSearch;
  navigate: (s: UrlSearch, o: { replace: boolean }) => void;
  open: (id: string, studio?: boolean) => void;
  create: () => void;
}) {
  const list = useMeetings(search, navigate);
  const columns: ListColumn<Meeting>[] = [
    {
      key: 'title',
      header: '회의 제목',
      cell: (m) => (
        <div>
          <b>{m.title}</b>
          {['refund', 'signup'].includes(m.id) && <small>예시</small>}
          <p className="line-clamp-1 max-w-md">{m.summary}</p>
        </div>
      ),
    },
    { key: 'date', header: '회의일', cell: (m) => m.date },
    {
      key: 'status',
      header: '진행 상태',
      cell: (m) => (
        <span>
          {status(m)} {m.versions.length ? ' · v' + m.versions.length : ''}
        </span>
      ),
    },
    {
      key: 'studio',
      header: '시연',
      cell: (m) =>
        !m.versions.length ? (
          <span aria-label="시연 없음">—</span>
        ) : (
          <Button
            variant="outline"
            onClick={(e) => {
              e.stopPropagation();
              open(m.id, true);
            }}
          >
            시연 열기
            <ArrowUpRight />
          </Button>
        ),
    },
  ];
  return (
    <WorkshopLayout>
      <header>
        <h1>회의 목록</h1>
        <Button onClick={create}>
          <Plus />
          회의 등록
        </Button>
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
          <ChoiceFilter
            name="phase"
            label="진행 상태"
            placeholder="전체"
            clearLabel="전체"
            nodes={['정리 완료', '시연 가능', '수정됨', '내용 필요'].map((value) => ({
              value,
              label: value,
            }))}
          />
          <FilterActions />
        </FilterPanel>
        <div className="count">총 {list.total ?? 0}건</div>
        <div className="results">
          <ListResult>
            <ResultTable columns={columns} rowId={(m) => m.id} onOpen={(m) => open(m.id)} />
          </ListResult>
        </div>
        <Pagination />
      </ListProvider>
      <p className="hint">
        이 브라우저에만 저장됩니다. 예시 회의로 시연과 의견 남기기를 체험해 보세요.
      </p>
    </WorkshopLayout>
  );
}
