import { createFileRoute } from '@tanstack/react-router';
import { MeetingListPage, meetingSearch } from '@/features/workshop';
export const Route = createFileRoute('/_demo/meetings/')({
  validateSearch: meetingSearch.validateSearch,
  beforeLoad: meetingSearch.beforeLoad,
  component: Screen,
});
function Screen() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <MeetingListPage
      search={search}
      navigate={(next, { replace }) => void navigate({ search: next, replace })}
      create={() => void navigate({ to: '/meetings/new', search })}
      open={(meetingId, studio, generate) =>
        void navigate({
          to: studio ? '/meetings/$meetingId/studio' : '/meetings/$meetingId',
          params: { meetingId },
          search,
          hash: generate ? 'generate' : '',
        })
      }
    />
  );
}
