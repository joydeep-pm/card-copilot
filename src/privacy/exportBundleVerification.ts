import type { UserDataPreferenceExportRow, UserIngestedDataExportBundle } from '@/db/operations/userDataControls';

export interface UserDataExportManifest {
  userId: number;
  exportedAt: string;
  scopes: string[];
  counts: {
    ingestionEvents: number;
    consentAuditEvents: number;
    preferences: number;
  };
  preferences: {
    categories: Record<UserDataPreferenceExportRow['category'], number>;
    favoritesCount: number;
    hasRecents: boolean;
    transactionHistoryEntries: number;
  };
  jsonBytes: number;
  fingerprint: string;
}

export interface UserDataExportVerificationIssue {
  key:
    | 'invalid_exported_at'
    | 'summary_count_mismatch'
    | 'summary_preference_mismatch'
    | 'invalid_preference_category'
    | 'duplicate_preference_key'
    | 'json_parse_failed'
    | 'json_bundle_mismatch';
  severity: 'warning' | 'error';
  message: string;
}

export interface UserDataExportVerificationResult {
  valid: boolean;
  status: 'pass' | 'warn' | 'fail';
  manifest: UserDataExportManifest;
  issues: UserDataExportVerificationIssue[];
}

const PREFERENCE_CATEGORIES: UserDataPreferenceExportRow['category'][] = [
  'transaction_history',
  'favorites',
  'recents',
  'connector_state',
  'consent',
  'other_ingestion',
];

function countTransactionHistoryEntries(preferences: UserDataPreferenceExportRow[]): number {
  const txRow = preferences.find((row) => row.key === 'transaction_history_v1');
  if (!txRow) return 0;
  try {
    const parsed = JSON.parse(txRow.value);
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

function byteLengthUtf8(text: string): number {
  return new TextEncoder().encode(text).length;
}

function fnv1aHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function preferenceCategoryCounts(preferences: UserDataPreferenceExportRow[]) {
  const counts: Record<UserDataPreferenceExportRow['category'], number> = {
    transaction_history: 0,
    favorites: 0,
    recents: 0,
    connector_state: 0,
    consent: 0,
    other_ingestion: 0,
  };
  for (const row of preferences) {
    counts[row.category] += 1;
  }
  return counts;
}

export function buildUserDataExportManifest(bundle: UserIngestedDataExportBundle): UserDataExportManifest {
  const categoryCounts = preferenceCategoryCounts(bundle.preferences);
  const jsonText = bundle.json || JSON.stringify(bundle, null, 2);
  return {
    userId: bundle.userId,
    exportedAt: bundle.exportedAt,
    scopes: [...bundle.scopes],
    counts: {
      ingestionEvents: bundle.ingestionEvents.length,
      consentAuditEvents: bundle.consentAuditEvents.length,
      preferences: bundle.preferences.length,
    },
    preferences: {
      categories: categoryCounts,
      favoritesCount: bundle.preferences.filter((row) => row.category === 'favorites').length,
      hasRecents: bundle.preferences.some((row) => row.category === 'recents'),
      transactionHistoryEntries: countTransactionHistoryEntries(bundle.preferences),
    },
    jsonBytes: byteLengthUtf8(jsonText),
    fingerprint: fnv1aHash(jsonText),
  };
}

export function verifyUserIngestedDataExportBundle(
  bundle: UserIngestedDataExportBundle
): UserDataExportVerificationResult {
  const issues: UserDataExportVerificationIssue[] = [];
  const manifest = buildUserDataExportManifest(bundle);
  const exportedAtValid = !Number.isNaN(Date.parse(bundle.exportedAt));
  if (!exportedAtValid) {
    issues.push({
      key: 'invalid_exported_at',
      severity: 'error',
      message: 'Export timestamp is not a valid ISO datetime.',
    });
  }

  if (
    bundle.summary.ingestionEvents !== manifest.counts.ingestionEvents ||
    bundle.summary.consentAuditEvents !== manifest.counts.consentAuditEvents ||
    bundle.summary.preferences !== manifest.counts.preferences
  ) {
    issues.push({
      key: 'summary_count_mismatch',
      severity: 'error',
      message: 'Bundle summary counts do not match exported array lengths.',
    });
  }

  if (
    bundle.summary.favoritesCount !== manifest.preferences.favoritesCount ||
    bundle.summary.hasRecents !== manifest.preferences.hasRecents ||
    bundle.summary.transactionHistoryEntries !== manifest.preferences.transactionHistoryEntries
  ) {
    issues.push({
      key: 'summary_preference_mismatch',
      severity: 'error',
      message: 'Bundle summary preference metrics do not match exported preferences.',
    });
  }

  const invalidCategoryRow = bundle.preferences.find((row) => !PREFERENCE_CATEGORIES.includes(row.category));
  if (invalidCategoryRow) {
    issues.push({
      key: 'invalid_preference_category',
      severity: 'error',
      message: `Preference row ${invalidCategoryRow.key} has an invalid category (${String(invalidCategoryRow.category)}).`,
    });
  }

  const seenKeys = new Set<string>();
  const duplicateKey = bundle.preferences.find((row) => {
    if (seenKeys.has(row.key)) return true;
    seenKeys.add(row.key);
    return false;
  });
  if (duplicateKey) {
    issues.push({
      key: 'duplicate_preference_key',
      severity: 'warning',
      message: `Duplicate preference key present in export: ${duplicateKey.key}`,
    });
  }

  try {
    const parsed = JSON.parse(bundle.json);
    const parsedUserId = Number((parsed as Record<string, unknown>).userId ?? NaN);
    const parsedIngestion = Array.isArray((parsed as Record<string, unknown>).ingestionEvents)
      ? ((parsed as Record<string, unknown>).ingestionEvents as unknown[]).length
      : -1;
    const parsedConsent = Array.isArray((parsed as Record<string, unknown>).consentAuditEvents)
      ? ((parsed as Record<string, unknown>).consentAuditEvents as unknown[]).length
      : -1;
    const parsedPreferences = Array.isArray((parsed as Record<string, unknown>).preferences)
      ? ((parsed as Record<string, unknown>).preferences as unknown[]).length
      : -1;

    if (
      parsedUserId !== bundle.userId ||
      parsedIngestion !== bundle.ingestionEvents.length ||
      parsedConsent !== bundle.consentAuditEvents.length ||
      parsedPreferences !== bundle.preferences.length
    ) {
      issues.push({
        key: 'json_bundle_mismatch',
        severity: 'error',
        message: 'Serialized JSON payload does not match the export bundle structure/counts.',
      });
    }
  } catch {
    issues.push({
      key: 'json_parse_failed',
      severity: 'error',
      message: 'Serialized export JSON is not parseable.',
    });
  }

  const status =
    issues.some((issue) => issue.severity === 'error')
      ? 'fail'
      : issues.length > 0
        ? 'warn'
        : 'pass';

  return {
    valid: status !== 'fail',
    status,
    manifest,
    issues,
  };
}

