import { eq, inArray } from 'drizzle-orm';
import { useAuthStore, type User } from '@/auth/store';
import { db } from '@/db/client';
import {
  cardDatabase,
  categories,
  ingestionEvents,
  merchantRewardMatrix,
  merchants,
  metadata,
  milestoneDefinitions,
  milestoneState,
  rewardRules,
  userCards,
  userCustomRewardRules,
  userPreferences,
  users,
} from '@/db/schema';
import { isSupabaseConfigured, REMOTE_SYNC_SCHEMA_READY, supabase } from './supabase';

type RowRecord = Record<string, unknown>;

const BATCH_SIZE = 300;

let syncQueue: Promise<void> = Promise.resolve();
let remoteSyncDisabledReason: string | null = null;
const unavailableRemoteTables = new Set<string>();

function disableRemoteSync(reason: string) {
  if (remoteSyncDisabledReason) return;
  remoteSyncDisabledReason = reason;
  console.warn(`[supabase-sync] Disabled remote sync: ${reason}`);
}

function isRemoteSyncDisabled() {
  return !REMOTE_SYNC_SCHEMA_READY || Boolean(remoteSyncDisabledReason);
}

function toSnakeCase(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1_$2')
    .toLowerCase();
}

function serializeValue(value: unknown): unknown {
  if (value instanceof Date) {
    return Math.floor(value.getTime() / 1000);
  }
  if (Array.isArray(value)) {
    return value.map((item) => serializeValue(item));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as RowRecord)) {
      out[k] = serializeValue(v);
    }
    return out;
  }
  return value;
}

function toRemoteRow(row: RowRecord): RowRecord {
  const out: RowRecord = {};
  for (const [key, value] of Object.entries(row)) {
    if (typeof value === 'undefined') continue;
    out[toSnakeCase(key)] = serializeValue(value);
  }
  return out;
}

function activeUser() {
  const { user, isAuthenticated, isLoading } = useAuthStore.getState();
  return isAuthenticated && !isLoading && user?.id && user.dbId > 0 ? user : null;
}

async function verifiedSession(userId?: number) {
  const local = activeUser();
  if (!supabase || !local || (userId !== undefined && userId !== local.dbId)) return null;
  const { data, error } = await supabase.auth.getSession();
  const session = data.session;
  if (error || !session?.access_token || !session.user?.id || session.user.is_anonymous) return null;
  const verified = await supabase.auth.getUser(session.access_token);
  const user = verified.data.user;
  if (verified.error || !user || user.is_anonymous || user.id !== session.user.id) return null;
  if (activeUser() !== local || !user.identities?.some((identity) =>
    identity.provider === 'google' && identity.identity_data?.sub === local.id
  )) return null;
  return { token: session.access_token, user, local };
}

type SyncScope = { token: string; local: User; owner?: string };

async function upsertRows(scope: SyncScope, tableName: string, rows: RowRecord[], onConflict = 'id') {
  if (!supabase || rows.length === 0 || isRemoteSyncDisabled()) return;
  if (unavailableRemoteTables.has(tableName)) return;

  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const { data, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || data.session?.access_token !== scope.token || activeUser() !== scope.local) return;
    // Legacy schemas without the owner constraint must reject this write. Never retry by local ID.
    const batch = rows.slice(i, i + BATCH_SIZE).map((row) =>
      scope.owner ? { ...toRemoteRow(row), auth_user_id: scope.owner } : toRemoteRow(row)
    );
    const { error } = await supabase
      .from(tableName)
      .upsert(batch, { onConflict: scope.owner ? 'auth_user_id,id' : onConflict, ignoreDuplicates: false })
      .setHeader('Authorization', `Bearer ${scope.token}`);

    if (error) {
      const code = (error as { code?: string }).code;
      if (code === 'PGRST205' || code === 'PGRST204' || code === '42P10') {
        unavailableRemoteTables.add(tableName);
        disableRemoteSync(`Remote schema mismatch on '${tableName}'.`);
        return;
      }
      if (code === '42501') {
        disableRemoteSync(`RLS denied writes on '${tableName}'. Configure policies or auth before enabling sync.`);
        return;
      }
      const message = (error as { message?: string }).message ?? 'Unknown error';
      if (message.toLowerCase().includes('network request failed')) {
        disableRemoteSync('Supabase network unavailable; continuing with local-only mode.');
        return;
      }
      throw new Error(`Remote sync failed for ${tableName}.`);
    }
  }
}

/**
 * Push static/reference tables to Supabase.
 */
export async function syncReferenceTablesToSupabase(): Promise<void> {
  if (!isSupabaseConfigured || !supabase || isRemoteSyncDisabled()) return;

  const scope = await verifiedSession();
  if (scope?.user.app_metadata?.role !== 'admin' || activeUser() !== scope.local) return;

  const [
    categoriesRows,
    merchantsRows,
    cardsRows,
    rewardRuleRows,
    milestoneDefinitionRows,
    merchantRewardMatrixRows,
    metadataRows,
  ] = await Promise.all([
    db.select().from(categories),
    db.select().from(merchants),
    db.select().from(cardDatabase),
    db.select().from(rewardRules),
    db.select().from(milestoneDefinitions),
    db.select().from(merchantRewardMatrix),
    db.select().from(metadata).where(inArray(metadata.key, ['seed_version', 'reward_cutover_baseline_date'])),
  ]);

  await upsertRows(scope, 'categories', categoriesRows as unknown as RowRecord[]);
  await upsertRows(scope, 'merchants', merchantsRows as unknown as RowRecord[]);
  await upsertRows(scope, 'card_database', cardsRows as unknown as RowRecord[]);
  await upsertRows(scope, 'reward_rules', rewardRuleRows as unknown as RowRecord[]);
  await upsertRows(scope, 'milestone_definitions', milestoneDefinitionRows as unknown as RowRecord[]);
  await upsertRows(scope, 'merchant_reward_matrix', merchantRewardMatrixRows as unknown as RowRecord[]);
  await upsertRows(scope, 'metadata', metadataRows as unknown as RowRecord[], 'key');
}

/**
 * Push one user's mutable tables to Supabase.
 */
export async function syncUserDataToSupabase(userId: number): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !Number.isSafeInteger(userId) || userId <= 0 || isRemoteSyncDisabled()) return;

  const session = await verifiedSession(userId);
  if (!session || activeUser() !== session.local) return;

  const [userRow] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (userRow?.id !== userId || userRow.googleId !== session.local.id || activeUser() !== session.local) return;
  const scope = { token: session.token, owner: session.user.id, local: session.local };

  const userCardRows = await db.select().from(userCards).where(eq(userCards.userId, userId));
  if (activeUser() !== scope.local) return;
  const userCardIds = userCardRows.map((row) => row.id);

  const [milestoneRows, preferenceRows, ingestionRows, customRuleRows] = await Promise.all([
    userCardIds.length > 0
      ? db.select().from(milestoneState).where(inArray(milestoneState.userCardId, userCardIds))
      : Promise.resolve([]),
    db.select().from(userPreferences).where(eq(userPreferences.userId, userId)),
    db.select().from(ingestionEvents).where(eq(ingestionEvents.userId, userId)),
    userCardIds.length > 0
      ? db.select().from(userCustomRewardRules).where(inArray(userCustomRewardRules.userCardId, userCardIds))
      : Promise.resolve([]),
  ]);

  await upsertRows(scope, 'users', [userRow as unknown as RowRecord]);
  await upsertRows(scope, 'user_cards', userCardRows as unknown as RowRecord[]);
  await upsertRows(scope, 'milestone_state', milestoneRows as unknown as RowRecord[]);
  await upsertRows(scope, 'user_preferences', preferenceRows as unknown as RowRecord[]);
  await upsertRows(scope, 'ingestion_events', ingestionRows as unknown as RowRecord[]);
  await upsertRows(scope, 'user_custom_reward_rules', customRuleRows as unknown as RowRecord[]);
}

/**
 * Fire-and-forget queued user sync to avoid write-path blocking.
 */
export function queueSupabaseUserSync(userId: number): void {
  if (!isSupabaseConfigured || isRemoteSyncDisabled()) return;

  syncQueue = syncQueue
    .then(async () => {
      await syncUserDataToSupabase(userId);
    })
    .catch(() => {
      console.warn('[supabase-sync] queued user sync failed.');
    });
}

/**
 * Fire-and-forget queued reference sync.
 */
export function queueSupabaseReferenceSync(): void {
  if (!isSupabaseConfigured || isRemoteSyncDisabled()) return;

  syncQueue = syncQueue
    .then(async () => {
      await syncReferenceTablesToSupabase();
    })
    .catch(() => {
      console.warn('[supabase-sync] queued reference sync failed.');
    });
}

/**
 * Push all known data for one user plus reference tables.
 */
export async function syncAllToSupabase(userId: number): Promise<void> {
  if (!isSupabaseConfigured || isRemoteSyncDisabled() || activeUser()?.dbId !== userId) return;
  await syncReferenceTablesToSupabase();
  await syncUserDataToSupabase(userId);
}
