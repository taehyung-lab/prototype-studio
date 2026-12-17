import { assertAllowed } from '@boosterlab/web-kit/permission';
import { queryClient } from '@/runtime/web-kit';
import { accountQuery } from '../api/meetings';
export function permissions(role: string | undefined) {
  return {
    status: 'ready' as const,
    allows: (action: string) => action === 'create' && (role === 'developer' || role === 'admin'),
  };
}
export async function requireMeetingCreate() {
  const user = await queryClient.query(accountQuery);
  assertAllowed(permissions(user.role), 'create');
}
