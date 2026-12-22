import type { UrlSearch } from '@boosterlab/web-kit/search';
import { Plus, ArrowUpRight, NotebookPen, AudioLines } from 'lucide-react';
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
import { type Meeting, meetingStatuses, status } from '../../model/meeting';
import { evidenceWarning } from '../../model/generation-input';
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
  const { list, shared, local, migrate, info } = useMeetings(search, navigate);
  const columns: ListColumn<Meeting>[] = [
    {
      key: 'title',
      header: '회의 제목',
      cell: (m) => (
        <div className="entry">
          <div className="page-icon">
            <NotebookPen size={19} />
          </div>
          <div>
            <b>{m.title}</b>
            {!!m.presentations?.length && (
              <small>
                {m.presentations.length}차 시연본 · v{m.presentations.at(-1)?.version}
              </small>
            )}
            {['refund', 'signup'].includes(m.id) && <small>예시</small>}
            <p className="line-clamp-1 max-w-md">{m.summary}</p>
          </div>
        </div>
      ),
    },
    { key: 'date', header: '회의일', cell: (m) => m.date },
    {
      key: 'status',
      header: '진행 상태',
      cell: (m) => (
        <span
          className={
            m.versions.length && !evidenceWarning(m, m.versions.at(-1)!) ? 'phase ready' : 'phase'
          }
        >
          {status(m)} {m.versions.length ? ' · v' + m.versions.length : ''}
          {m.versions.length > 0 &&
            evidenceWarning(m, m.versions.at(-1)!) &&
            ' · ' + evidenceWarning(m, m.versions.at(-1)!).split(' · ')[0]}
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
        <div>
          <div className="eyebrow">
            <AudioLines size={16} />
            프로젝트
          </div>
          <h1>회의 목록</h1>
          <p>프로젝트마다 회의 자료를 모으고 개발 중인 버전과 회차별 시연본을 관리하세요.</p>
        </div>
        <Button onClick={create}>
          <Plus />
          회의 등록
        </Button>
      </header>
      {shared && local.length > 0 && (
        <div className="notice">
          이 브라우저에만 있는 회의가 있습니다.{' '}
          <Button variant="outline" onClick={() => void migrate()}>
            기존 회의 {local.length}건 가져오기
          </Button>
        </div>
      )}
      {info && <p role="status">{info}</p>}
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
            nodes={meetingStatuses.map((value) => ({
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
        {shared
          ? '이 컴퓨터의 PostgreSQL에 저장됩니다. 같은 서버 주소에서 다른 브라우저로 열 수 있습니다.'
          : '이 브라우저에만 저장됩니다. 다른 브라우저에서 보려면 서버 저장을 설정하세요.'}
      </p>
    </WorkshopLayout>
  );
}
