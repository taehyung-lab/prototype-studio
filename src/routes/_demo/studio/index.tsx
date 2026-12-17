import { StudioPage } from '@/features/studio';
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/_demo/studio/')({ component: StudioPage });
