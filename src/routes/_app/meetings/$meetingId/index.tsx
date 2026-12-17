import { MeetingDetailPage, meetingSearch } from '@/features/meetings';
import { createFileRoute } from '@tanstack/react-router';
export const Route = createFileRoute('/_app/meetings/$meetingId/')({
  validateSearch: meetingSearch.validateSearch,
  component: MeetingDetail,
});
function MeetingDetail() {
  const { meetingId } = Route.useParams();
  const navigate = Route.useNavigate();
  const search = Route.useSearch();
  return (
    <MeetingDetailPage id={meetingId} onBack={() => void navigate({ to: '/meetings', search })} />
  );
}
