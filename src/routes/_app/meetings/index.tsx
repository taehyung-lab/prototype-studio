import { MeetingListPage, meetingSearch } from '@/features/meetings';
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/meetings/')({
  validateSearch: meetingSearch.validateSearch,
  beforeLoad: meetingSearch.beforeLoad,
  component: Meetings,
});
function Meetings() {
  const navigate = Route.useNavigate();
  const search = Route.useSearch();
  return (
    <MeetingListPage
      urlSearch={search}
      navigate={(next, { replace }) => void navigate({ search: next, replace })}
      onOpen={(meetingId) =>
        void navigate({ to: '/meetings/$meetingId', params: { meetingId }, search })
      }
      onCreate={() => void navigate({ to: '/meetings/new' })}
    />
  );
}
