import {
  syncAllToSupabase, syncUserDataToSupabase, queueSupabaseUserSync,
  syncReferenceTablesToSupabase, queueSupabaseReferenceSync,
} from '@/remote/sync';
import { users } from '@/db/schema';

const mockAuth = jest.fn();
jest.mock('@/auth/store', () => ({ useAuthStore: { getState: () => mockAuth() } }));
const mockGetSession = jest.fn();
const mockGetUser = jest.fn();
const mockUpsert = jest.fn();
const mockSelect = jest.fn();
const mockHeader = jest.fn();
jest.mock('@/db/client', () => ({ db: { select: () => mockSelect() } }));
jest.mock('@supabase/supabase-js', () => ({ createClient: jest.fn() }));
let mockReady = true;
jest.mock('@/remote/supabase', () => ({
  get REMOTE_SYNC_SCHEMA_READY() { return mockReady; },
  isSupabaseConfigured: true,
  supabase: {
    auth: { getSession: () => mockGetSession(), getUser: () => mockGetUser() },
    from: () => ({ upsert: mockUpsert }),
  },
}));

const user = { id: 'owner', identities: [{ provider: 'google', identity_data: { sub: 'subject' } }] };
const session = { data: { session: { user, access_token: 'test-token' } } };
beforeEach(() => {
  jest.resetAllMocks();
  mockReady = true;
  mockAuth.mockReturnValue({ isAuthenticated: true, user: { id: 'subject', dbId: 1 } });
  mockGetSession.mockResolvedValue(session);
  mockGetUser.mockResolvedValue({ data: { user } });
  mockSelect.mockReturnValue({
    from: (table: unknown) => ({
      where: () => table === users ? { limit: () => [{ id: 1, googleId: 'subject' }] } : [],
    }),
  });
  mockUpsert.mockReturnValue({ setHeader: mockHeader });
  mockHeader.mockResolvedValue({ error: null });
});

it('keeps all configured sync paths local-only with the production schema gate', async () => {
  mockReady = jest.requireActual('@/remote/supabase').REMOTE_SYNC_SCHEMA_READY;
  expect(mockReady).toBe(false);
  queueSupabaseUserSync(1);
  queueSupabaseReferenceSync();
  await syncAllToSupabase(1);
  await syncUserDataToSupabase(1);
  await syncReferenceTablesToSupabase();
  await new Promise((resolve) => setImmediate(resolve));
  expect(mockGetSession).not.toHaveBeenCalled();
  expect(mockSelect).not.toHaveBeenCalled();
  expect(mockUpsert).not.toHaveBeenCalled();
});

it('blocks signed-out queued and direct uploads before reading local data', async () => {
  mockGetSession.mockResolvedValue({ data: { session: null } });
  queueSupabaseUserSync(1);
  await syncAllToSupabase(1);
  await new Promise((resolve) => setImmediate(resolve));
  expect(mockSelect).not.toHaveBeenCalled();
  expect(mockUpsert).not.toHaveBeenCalled();
});

it('rejects a different Google account even with a valid Supabase session', async () => {
  mockGetUser.mockResolvedValue({ data: { user: { ...user, identities: [] } } });
  await syncUserDataToSupabase(1);
  expect(mockUpsert).not.toHaveBeenCalled();
});

it('stops if sign-out happens while reading local data', async () => {
  mockGetSession.mockResolvedValueOnce(session).mockResolvedValue({ data: { session: null } });
  await syncUserDataToSupabase(1);
  expect(mockUpsert).not.toHaveBeenCalled();
});

it('pins the verified session and namespaces local IDs by owner', async () => {
  await syncUserDataToSupabase(1);
  expect(mockUpsert).toHaveBeenCalledWith(
    [{ id: 1, google_id: 'subject', auth_user_id: 'owner' }],
    { onConflict: 'auth_user_id,id', ignoreDuplicates: false }
  );
  expect(mockHeader).toHaveBeenCalledWith('Authorization', 'Bearer test-token');
});

it.each([
  { isAuthenticated: false, user: null },
  { isAuthenticated: true, user: { id: 'subject', dbId: 2 } },
  { isAuthenticated: true, user: { id: 'other', dbId: 1 } },
])('blocks a stale Supabase session when app auth changes to %j', async (state) => {
  mockAuth.mockReturnValue(state);
  await syncAllToSupabase(1);
  await syncUserDataToSupabase(1);
  expect(mockSelect).not.toHaveBeenCalled();
  expect(mockUpsert).not.toHaveBeenCalled();
});

it('stops an in-flight upload when the app switches accounts', async () => {
  mockGetSession.mockResolvedValueOnce(session).mockImplementation(() => {
    mockAuth.mockReturnValue({ isAuthenticated: true, user: { id: 'other', dbId: 2 } });
    return session;
  });
  await syncUserDataToSupabase(1);
  expect(mockSelect).toHaveBeenCalled();
  expect(mockUpsert).not.toHaveBeenCalled();
});
