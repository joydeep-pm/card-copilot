import { and, eq, inArray, like, or } from 'drizzle-orm';
import { db } from '@/db/client';
import { consentAuditEvents, ingestionEvents, userPreferences } from '@/db/schema';
import { queueSupabaseUserSync } from '@/remote/sync';
import { trackAnalyticsEvent } from '@/analytics/events';
import { getSecurityControlsReport } from '@/security/controls';
import { buildSecurityPostureScorecard } from '@/security/posture';
import { checkExportEnforcement } from '@/security/enforcementCheck';

type UserDataExportScope = 'ingested' | 'consent' | 'preferences';

export interface ExportUserIngestedDataOptions {
  includeRawPayload?: boolean;
  includeParsedPayload?: boolean;
  includeMetadata?: boolean;
  ingestionLimit?: number;
  consentLimit?: number;
}

export interface DeleteUserIngestedDataOptions {
  dryRun?: boolean;
  deleteConsentAudit?: boolean;
  deleteIngestionEvents?: boolean;
  deleteIngestedPreferences?: boolean;
}

export interface UserDataPreferenceExportRow {
  id: number;
  key: string;
  value: string;
  category: 'transaction_history' | 'favorites' | 'recents' | 'connector_state' | 'consent' | 'other_ingestion';
}

export interface UserIngestedDataExportBundle {
  userId: number;
  exportedAt: string;
  scopes: UserDataExportScope[];
  ingestionEvents: Record<string, unknown>[];
  consentAuditEvents: Record<string, unknown>[];
  preferences: UserDataPreferenceExportRow[];
  summary: {
    ingestionEvents: number;
    consentAuditEvents: number;
    preferences: number;
    transactionHistoryEntries: number;
    favoritesCount: number;
    hasRecents: boolean;
  };
  json: string;
}

export interface UserIngestedDataDeleteResult {
  userId: number;
  dryRun: boolean;
  deleted: {
    ingestionEvents: number;
    consentAuditEvents: number;
    preferences: number;
  };
  preferenceBreakdown: Record<UserDataPreferenceExportRow['category'], number>;
}

const INGESTED_PREFERENCE_EXACT_KEYS = new Set([
  'transaction_history_v1',
  'recent_merchants',
  'gmail_data_access_consent',
  'gmail_connector_connected',
  'gmail_connector_last_sync_at',
  'gmail_connector_last_error',
  'gmail_filter_policy',
  'sms_ingestion_mode',
  'sms_connector_last_sync_at',
  'sms_connector_last_error',
  'voice_query_enabled',
  'share_intent_enabled',
  'location_suggestions_enabled',
  'milestone_boost_enabled',
  'milestone_nudge_window_days',
  'milestone_nudge_cooldown_hours',
  'milestone_nudge_dispatch_history_v1',
]);

const INGESTED_PREFERENCE_PREFIXES = [
  'favorite_merchant_',
];

export function classifyUserIngestedPreferenceKey(
  key: string
): UserDataPreferenceExportRow['category'] | null {
  if (!key) return null;
  if (key === 'transaction_history_v1') return 'transaction_history';
  if (key === 'recent_merchants') return 'recents';
  if (key.startsWith('favorite_merchant_')) return 'favorites';
  if (key.startsWith('gmail_') || key.startsWith('sms_')) return 'connector_state';
  if (key.endsWith('_consent') || key.includes('consent')) return 'consent';
  if (
    key.startsWith('voice_') ||
    key.startsWith('share_') ||
    key.startsWith('location_') ||
    key.startsWith('milestone_nudge_') ||
    key === 'milestone_boost_enabled'
  ) {
    return 'other_ingestion';
  }
  return null;
}

export function isUserIngestedDataPreferenceKey(key: string): boolean {
  if (INGESTED_PREFERENCE_EXACT_KEYS.has(key)) return true;
  return INGESTED_PREFERENCE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

function serializeDate(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function sanitizeJsonObject(
  value: unknown,
  enabled: boolean
): Record<string, unknown> | null {
  if (!enabled) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

async function listUserIngestedPreferenceRows(userId: number): Promise<UserDataPreferenceExportRow[]> {
  const rows = await db
    .select()
    .from(userPreferences)
    .where(
      and(
        eq(userPreferences.userId, userId),
        or(
          eq(userPreferences.key, 'transaction_history_v1'),
          eq(userPreferences.key, 'recent_merchants'),
          eq(userPreferences.key, 'gmail_data_access_consent'),
          eq(userPreferences.key, 'gmail_connector_connected'),
          eq(userPreferences.key, 'gmail_connector_last_sync_at'),
          eq(userPreferences.key, 'gmail_connector_last_error'),
          eq(userPreferences.key, 'gmail_filter_policy'),
          eq(userPreferences.key, 'sms_ingestion_mode'),
          eq(userPreferences.key, 'sms_connector_last_sync_at'),
          eq(userPreferences.key, 'sms_connector_last_error'),
          eq(userPreferences.key, 'voice_query_enabled'),
          eq(userPreferences.key, 'share_intent_enabled'),
          eq(userPreferences.key, 'location_suggestions_enabled'),
          eq(userPreferences.key, 'milestone_boost_enabled'),
          eq(userPreferences.key, 'milestone_nudge_window_days'),
          eq(userPreferences.key, 'milestone_nudge_cooldown_hours'),
          eq(userPreferences.key, 'milestone_nudge_dispatch_history_v1'),
          like(userPreferences.key, 'favorite_merchant_%')
        )
      )
    );

  return rows
    .map((row) => {
      const category = classifyUserIngestedPreferenceKey(row.key);
      if (!category) return null;
      return {
        id: row.id,
        key: row.key,
        value: row.value,
        category,
      } satisfies UserDataPreferenceExportRow;
    })
    .filter((row): row is UserDataPreferenceExportRow => row !== null)
    .sort((a, b) => a.key.localeCompare(b.key));
}

function countTransactionHistoryEntries(preferences: UserDataPreferenceExportRow[]): number {
  const txPref = preferences.find((row) => row.key === 'transaction_history_v1');
  if (!txPref) return 0;
  try {
    const parsed = JSON.parse(txPref.value);
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

export async function exportUserIngestedData(
  userId: number,
  options: ExportUserIngestedDataOptions = {}
): Promise<UserIngestedDataExportBundle> {
  // Security enforcement gate for raw data export
  const scorecard = buildSecurityPostureScorecard(getSecurityControlsReport());
  const enforcement = checkExportEnforcement(scorecard);
  trackAnalyticsEvent('security_enforcement_decision', enforcement.telemetry);
  if (enforcement.verdict === 'block') {
    // Return empty bundle with actionable detail instead of crashing
    const emptyBundle: UserIngestedDataExportBundle = {
      userId,
      exportedAt: new Date().toISOString(),
      scopes: [],
      ingestionEvents: [],
      consentAuditEvents: [],
      preferences: [],
      summary: {
        ingestionEvents: 0,
        consentAuditEvents: 0,
        preferences: 0,
        transactionHistoryEntries: 0,
        favoritesCount: 0,
        hasRecents: false,
      },
      json: JSON.stringify({
        blocked: true,
        reason: enforcement.reasons.join(' '),
        requiredActions: enforcement.requiredActions,
      }),
    };
    return emptyBundle;
  }

  const includeRawPayload = options.includeRawPayload ?? false;
  const includeParsedPayload = options.includeParsedPayload ?? true;
  const includeMetadata = options.includeMetadata ?? true;

  const [ingestionRows, consentRows, preferenceRows] = await Promise.all([
    db
      .select()
      .from(ingestionEvents)
      .where(eq(ingestionEvents.userId, userId))
      .orderBy(ingestionEvents.createdAt)
      .limit(Math.max(1, Math.min(options.ingestionLimit ?? 5000, 20_000))),
    db
      .select()
      .from(consentAuditEvents)
      .where(eq(consentAuditEvents.userId, userId))
      .orderBy(consentAuditEvents.createdAt)
      .limit(Math.max(1, Math.min(options.consentLimit ?? 5000, 20_000))),
    listUserIngestedPreferenceRows(userId),
  ]);

  const ingestionEventsExport = ingestionRows.map((row) => ({
    id: row.id,
    source: row.source,
    sourceEventId: row.sourceEventId ?? null,
    parseStatus: row.parseStatus,
    merchantKey: row.merchantKey ?? null,
    merchantLabel: row.merchantLabel ?? null,
    channel: row.channel,
    amount: row.amount ?? null,
    currency: row.currency,
    eventTimestamp: serializeDate(row.eventTimestamp),
    eventKind:
      row.parsedPayload && typeof row.parsedPayload === 'object' && !Array.isArray(row.parsedPayload)
        ? ((row.parsedPayload as Record<string, unknown>).eventKind ?? null)
        : null,
    parseNotes: row.parseNotes ?? null,
    parseError: row.parseError ?? null,
    rawPayload: sanitizeJsonObject(row.rawPayload, includeRawPayload),
    parsedPayload: sanitizeJsonObject(row.parsedPayload, includeParsedPayload),
    metadata: sanitizeJsonObject(row.metadata, includeMetadata),
    createdAt: serializeDate(row.createdAt),
    updatedAt: serializeDate(row.updatedAt),
  }));

  const consentAuditExport = consentRows.map((row) => ({
    id: row.id,
    source: row.source,
    consentKey: row.consentKey,
    eventType: row.eventType,
    previousValue: row.previousValue ?? null,
    newValue: row.newValue ?? null,
    metadata: sanitizeJsonObject(row.metadata, includeMetadata),
    createdAt: serializeDate(row.createdAt),
  }));

  const transactionHistoryEntries = countTransactionHistoryEntries(preferenceRows);
  const favoritesCount = preferenceRows.filter((row) => row.category === 'favorites').length;
  const hasRecents = preferenceRows.some((row) => row.category === 'recents');

  const bundleBase = {
    userId,
    exportedAt: new Date().toISOString(),
    scopes: ['ingested', 'consent', 'preferences'] as UserDataExportScope[],
    ingestionEvents: ingestionEventsExport,
    consentAuditEvents: consentAuditExport,
    preferences: preferenceRows,
    summary: {
      ingestionEvents: ingestionEventsExport.length,
      consentAuditEvents: consentAuditExport.length,
      preferences: preferenceRows.length,
      transactionHistoryEntries,
      favoritesCount,
      hasRecents,
    },
  };

  return {
    ...bundleBase,
    json: JSON.stringify(bundleBase, null, 2),
  };
}

function emptyPreferenceBreakdown(): Record<UserDataPreferenceExportRow['category'], number> {
  return {
    transaction_history: 0,
    favorites: 0,
    recents: 0,
    connector_state: 0,
    consent: 0,
    other_ingestion: 0,
  };
}

export async function deleteUserIngestedData(
  userId: number,
  options: DeleteUserIngestedDataOptions = {}
): Promise<UserIngestedDataDeleteResult> {
  // Security enforcement gate for data deletion (shares export surface)
  const scorecard = buildSecurityPostureScorecard(getSecurityControlsReport());
  const enforcement = checkExportEnforcement(scorecard);
  trackAnalyticsEvent('security_enforcement_decision', enforcement.telemetry);
  if (enforcement.verdict === 'block') {
    return {
      userId,
      dryRun: true,
      deleted: { ingestionEvents: 0, consentAuditEvents: 0, preferences: 0 },
      preferenceBreakdown: emptyPreferenceBreakdown(),
    };
  }

  const dryRun = options.dryRun ?? false;
  const deleteConsentAudit = options.deleteConsentAudit ?? true;
  const deleteIngestionEvents = options.deleteIngestionEvents ?? true;
  const deleteIngestedPreferences = options.deleteIngestedPreferences ?? true;

  const result: UserIngestedDataDeleteResult = {
    userId,
    dryRun,
    deleted: {
      ingestionEvents: 0,
      consentAuditEvents: 0,
      preferences: 0,
    },
    preferenceBreakdown: emptyPreferenceBreakdown(),
  };

  const [ingestionRows, consentRows, preferenceRows] = await Promise.all([
    deleteIngestionEvents
      ? db.select({ id: ingestionEvents.id }).from(ingestionEvents).where(eq(ingestionEvents.userId, userId))
      : Promise.resolve([]),
    deleteConsentAudit
      ? db.select({ id: consentAuditEvents.id }).from(consentAuditEvents).where(eq(consentAuditEvents.userId, userId))
      : Promise.resolve([]),
    deleteIngestedPreferences ? listUserIngestedPreferenceRows(userId) : Promise.resolve([]),
  ]);

  result.deleted.ingestionEvents = ingestionRows.length;
  result.deleted.consentAuditEvents = consentRows.length;
  result.deleted.preferences = preferenceRows.length;
  preferenceRows.forEach((row) => {
    result.preferenceBreakdown[row.category] += 1;
  });

  if (dryRun) {
    return result;
  }

  if (deleteIngestionEvents && ingestionRows.length > 0) {
    await db
      .delete(ingestionEvents)
      .where(inArray(ingestionEvents.id, ingestionRows.map((row) => row.id)));
  }

  if (deleteConsentAudit && consentRows.length > 0) {
    await db
      .delete(consentAuditEvents)
      .where(inArray(consentAuditEvents.id, consentRows.map((row) => row.id)));
  }

  if (deleteIngestedPreferences && preferenceRows.length > 0) {
    await db
      .delete(userPreferences)
      .where(inArray(userPreferences.id, preferenceRows.map((row) => row.id)));
  }

  queueSupabaseUserSync(userId);
  return result;
}
