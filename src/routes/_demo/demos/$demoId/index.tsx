import { createFileRoute } from '@tanstack/react-router';
import { DemoPage } from '@/features/demos';
export const Route = createFileRoute('/_demo/demos/$demoId/')({ component: Screen });
function Screen() {
  const { demoId } = Route.useParams();
  const navigate = Route.useNavigate();
  return <DemoPage key={demoId} id={demoId} back={() => void navigate({ to: '/demos' })} />;
}
