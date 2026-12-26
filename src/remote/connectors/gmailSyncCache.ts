import type { QueryClient } from '@tanstack/react-query';

type QueryInvalidator = Pick<QueryClient, 'invalidateQueries'>;

/**
 * Gmail sync can add detected cards, which in turn affect wallet and recommendation views.
 * Invalidate the relevant user-scoped caches after a successful sync run.
 */
export function invalidatePostGmailSyncCaches(queryClient: QueryInvalidator, userId: number) {
  if (!Number.isFinite(userId) || userId <= 0) return;

  queryClient.invalidateQueries({ queryKey: ['userCards', userId] });
  queryClient.invalidateQueries({ queryKey: ['recommendations', userId] });
  queryClient.invalidateQueries({ queryKey: ['milestones', userId] });
}
