import { createFileRoute } from '@tanstack/react-router';
import { MeetingCreatePage, meetingSearch } from '@/features/workshop';
export const Route = createFileRoute('/_demo/meetings/new/')({
  validateSearch: meetingSearch.validateSearch,

  component: Screen,
});
function Screen() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <MeetingCreatePage
      back={() => void navigate({ to: '/meetings', search, replace: true })}
      created={(meetingId) =>
        navigate({ to: '/meetings/$meetingId', params: { meetingId }, search, replace: true })
      }
      demo={(meetingId) =>
        navigate({
          to: '/meetings/$meetingId/studio',
          params: { meetingId },
          search,
          replace: true,
        })
      }
    />
  );
}
