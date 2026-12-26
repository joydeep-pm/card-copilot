import type { UserIngestedDataExportBundle } from '@/db/operations/userDataControls';
import { buildUserDataExportManifest, verifyUserIngestedDataExportBundle } from '@/privacy/exportBundleVerification';

function buildBundle(overrides: Partial<UserIngestedDataExportBundle> = {}): UserIngestedDataExportBundle {
  const base: Omit<UserIngestedDataExportBundle, 'json'> = {
    userId: 42,
    exportedAt: '2026-02-24T18:30:00.000Z',
    scopes: ['ingested', 'consent', 'preferences'],
    ingestionEvents: [{ id: 1 }, { id: 2 }],
    consentAuditEvents: [{ id: 9 }],
    preferences: [
      { id: 1, key: 'transaction_history_v1', value: '[{\"id\":1},{\"id\":2}]', category: 'transaction_history' },
      { id: 2, key: 'recent_merchants', value: '[\"swiggy\"]', category: 'recents' },
      { id: 3, key: 'favorite_merchant_swiggy', value: 'true', category: 'favorites' },
    ],
    summary: {
      ingestionEvents: 2,
      consentAuditEvents: 1,
      preferences: 3,
      transactionHistoryEntries: 2,
      favoritesCount: 1,
      hasRecents: true,
    },
  };

  const merged = { ...base, ...overrides };
  return {
    ...merged,
    json:
      overrides.json ??
      JSON.stringify(
        {
          userId: merged.userId,
          exportedAt: merged.exportedAt,
          scopes: merged.scopes,
          ingestionEvents: merged.ingestionEvents,
          consentAuditEvents: merged.consentAuditEvents,
          preferences: merged.preferences,
          summary: merged.summary,
        },
        null,
        2
      ),
  };
}

describe('privacy/exportBundleVerification', () => {
  it('builds a manifest and validates a consistent export bundle', () => {
    const bundle = buildBundle();
    const manifest = buildUserDataExportManifest(bundle);
    const result = verifyUserIngestedDataExportBundle(bundle);

    expect(manifest.counts.ingestionEvents).toBe(2);
    expect(manifest.preferences.favoritesCount).toBe(1);
    expect(manifest.fingerprint).toHaveLength(8);
    expect(result.status).toBe('pass');
    expect(result.valid).toBe(true);
    expect(result.issues).toHaveLength(0);
  });

  it('detects summary mismatches and malformed serialized JSON', () => {
    const bundle = buildBundle({
      summary: {
        ingestionEvents: 99,
        consentAuditEvents: 1,
        preferences: 3,
        transactionHistoryEntries: 0,
        favoritesCount: 1,
        hasRecents: false,
      },
      json: '{"userId":42,"ingestionEvents":[]}',
    });

    const result = verifyUserIngestedDataExportBundle(bundle);
    expect(result.status).toBe('fail');
    expect(result.issues.map((x) => x.key)).toEqual(
      expect.arrayContaining(['summary_count_mismatch', 'summary_preference_mismatch', 'json_bundle_mismatch'])
    );
  });

  it('warns on duplicate preference keys', () => {
    const bundle = buildBundle({
      preferences: [
        { id: 1, key: 'recent_merchants', value: '[]', category: 'recents' },
        { id: 2, key: 'recent_merchants', value: '[]', category: 'recents' },
      ],
      summary: {
        ingestionEvents: 2,
        consentAuditEvents: 1,
        preferences: 2,
        transactionHistoryEntries: 0,
        favoritesCount: 0,
        hasRecents: true,
      },
    });

    const result = verifyUserIngestedDataExportBundle(bundle);
    expect(result.status).toBe('warn');
    expect(result.valid).toBe(true);
    expect(result.issues.map((x) => x.key)).toContain('duplicate_preference_key');
  });
});

