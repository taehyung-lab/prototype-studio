import { createFileRoute } from '@tanstack/react-router';
import { MeetingPage, meetingSearch } from '@/features/workshop';
export const Route = createFileRoute('/_demo/meetings/$meetingId/studio/')({
  validateSearch: meetingSearch.validateSearch,

  component: Screen,
});
function Screen() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { meetingId } = Route.useParams();
  return (
    <MeetingPage
      key={meetingId}
      id={meetingId}
      studio={true}
      back={() => void navigate({ to: '/meetings', search })}
      detail={() => void navigate({ to: '/meetings/$meetingId', params: { meetingId }, search })}
      show={() =>
        void navigate({ to: '/meetings/$meetingId/studio', params: { meetingId }, search })
      }
    />
  );
}
