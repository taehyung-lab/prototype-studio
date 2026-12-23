import { createFileRoute } from '@tanstack/react-router';
import { DemoListPage } from '@/features/demos';
export const Route = createFileRoute('/_demo/demos/')({ component: Screen });
function Screen() {
  const navigate = Route.useNavigate();
  return (
    <DemoListPage open={(demoId) => void navigate({ to: '/demos/$demoId', params: { demoId } })} />
  );
}
