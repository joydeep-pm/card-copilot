import type { UserIngestedDataDeleteResult } from '@/db/operations/userDataControls';
import type { UserDataExportManifest } from '@/privacy/exportBundleVerification';
import { reconcileExportManifestWithDeleteResult } from '@/privacy/exportDeletionReconciliation';

function manifest(overrides: Partial<UserDataExportManifest> = {}): UserDataExportManifest {
  return {
    userId: 7,
    exportedAt: '2026-02-24T18:00:00Z',
    scopes: ['ingested', 'consent', 'preferences'],
    counts: { ingestionEvents: 10, consentAuditEvents: 3, preferences: 5 },
    preferences: {
      categories: {
        transaction_history: 1,
        favorites: 2,
        recents: 1,
        connector_state: 1,
        consent: 0,
        other_ingestion: 0,
      },
      favoritesCount: 2,
      hasRecents: true,
      transactionHistoryEntries: 4,
    },
    jsonBytes: 1000,
    fingerprint: 'deadbeef',
    ...overrides,
  };
}

function deleteResult(overrides: Partial<UserIngestedDataDeleteResult> = {}): UserIngestedDataDeleteResult {
  return {
    userId: 7,
    dryRun: false,
    deleted: { ingestionEvents: 10, consentAuditEvents: 3, preferences: 5 },
    preferenceBreakdown: {
      transaction_history: 1,
      favorites: 2,
      recents: 1,
      connector_state: 1,
      consent: 0,
      other_ingestion: 0,
    },
    ...overrides,
  };
}

describe('privacy/exportDeletionReconciliation', () => {
  it('passes when delete counts match and post-delete export is empty', () => {
    const result = reconcileExportManifestWithDeleteResult({
      beforeExport: manifest(),
      deleteResult: deleteResult(),
      afterExport: manifest({
        counts: { ingestionEvents: 0, consentAuditEvents: 0, preferences: 0 },
        preferences: {
          categories: {
            transaction_history: 0,
            favorites: 0,
            recents: 0,
            connector_state: 0,
            consent: 0,
            other_ingestion: 0,
          },
          favoritesCount: 0,
          hasRecents: false,
          transactionHistoryEntries: 0,
        },
      }),
    });

    expect(result.status).toBe('pass');
    expect(result.issues).toHaveLength(0);
  });

  it('warns for dry-run reconciliation and mismatched counts', () => {
    const result = reconcileExportManifestWithDeleteResult({
      beforeExport: manifest(),
      deleteResult: deleteResult({
        dryRun: true,
        deleted: { ingestionEvents: 8, consentAuditEvents: 3, preferences: 5 },
      }),
    });

    expect(result.status).toBe('warn');
    expect(result.issues.map((x) => x.key)).toEqual(
      expect.arrayContaining(['dry_run_used_for_reconciliation', 'pre_delete_mismatch'])
    );
  });

  it('fails when post-delete export has impossible growth', () => {
    const result = reconcileExportManifestWithDeleteResult({
      beforeExport: manifest(),
      deleteResult: deleteResult(),
      afterExport: manifest({
        counts: { ingestionEvents: 12, consentAuditEvents: 0, preferences: 0 },
      }),
    });

    expect(result.status).toBe('fail');
    expect(result.issues.map((x) => x.key)).toContain('post_delete_growth_detected');
  });
});

