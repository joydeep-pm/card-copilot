import { invalidatePostGmailSyncCaches } from '@/remote/connectors/gmailSyncCache';
import type { QueryClient } from '@tanstack/react-query';

describe('remote/connectors/gmailSyncCache', () => {
  it('invalidates user-scoped caches after successful Gmail sync', () => {
    const invalidateQueries = jest.fn();
    const queryClient = { invalidateQueries } as Pick<QueryClient, 'invalidateQueries'>;

    invalidatePostGmailSyncCaches(queryClient, 42);

    expect(invalidateQueries).toHaveBeenCalledTimes(3);
    expect(invalidateQueries).toHaveBeenNthCalledWith(1, { queryKey: ['userCards', 42] });
    expect(invalidateQueries).toHaveBeenNthCalledWith(2, { queryKey: ['recommendations', 42] });
    expect(invalidateQueries).toHaveBeenNthCalledWith(3, { queryKey: ['milestones', 42] });
  });

  it('is a no-op for invalid user ids', () => {
    const invalidateQueries = jest.fn();
    const queryClient = { invalidateQueries } as Pick<QueryClient, 'invalidateQueries'>;

    invalidatePostGmailSyncCaches(queryClient, 0);
    invalidatePostGmailSyncCaches(queryClient, -1);
    invalidatePostGmailSyncCaches(queryClient, Number.NaN);

    expect(invalidateQueries).not.toHaveBeenCalled();
  });
});
