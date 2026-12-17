import { MeetingCreatePage, requireMeetingCreate } from '@/features/meetings';
import { createFileRoute } from '@tanstack/react-router';
export const Route = createFileRoute('/_app/meetings/new')({
  beforeLoad: requireMeetingCreate,
  component: MeetingCreatePage,
});
