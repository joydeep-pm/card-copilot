import {
  buildRetentionRecordsFromExportBundle,
  executeRetentionPlanForUser,
  type RetentionExecutionDbAdapter,
} from '@/db/operations/retentionExecution';
import type { UserIngestedDataExportBundle } from '@/db/operations/userDataControls';

function bundle(): UserIngestedDataExportBundle {
  return {
    userId: 7,
    exportedAt: '2026-02-28T00:00:00.000Z',
    scopes: ['ingested', 'consent', 'preferences'],
    ingestionEvents: [
      {
        id: 101,
        createdAt: '2025-01-01T00:00:00.000Z',
        rawPayload: { body: 'old' },
      },
      {
        id: 102,
        createdAt: '2025-12-20T00:00:00.000Z',
        rawPayload: { body: 'newer' },
      },
    ],
    consentAuditEvents: [],
    preferences: [{ id: 501, key: 'voice_query_enabled', value: 'true', category: 'other_ingestion' }],
    summary: {
      ingestionEvents: 2,
      consentAuditEvents: 0,
      preferences: 1,
      transactionHistoryEntries: 0,
      favoritesCount: 0,
      hasRecents: false,
    },
    json: '{}',
  };
}

function adapterMocks(): RetentionExecutionDbAdapter & {
  calls: {
    redactions: number[][];
    deleteIngestion: number[][];
    deleteConsent: number[][];
    deletePrefs: number[][];
    syncUsers: number[];
  };
} {
  const calls = {
    redactions: [] as number[][],
    deleteIngestion: [] as number[][],
    deleteConsent: [] as number[][],
    deletePrefs: [] as number[][],
    syncUsers: [] as number[],
  };
  return {
    calls,
    async redactIngestionRawPayloads(ids: number[]) {
      calls.redactions.push(ids);
      return ids.length;
    },
    async deleteIngestionEvents(ids: number[]) {
      calls.deleteIngestion.push(ids);
      return ids.length;
    },
    async deleteConsentAuditEvents(ids: number[]) {
      calls.deleteConsent.push(ids);
      return ids.length;
    },
    async deletePreferences(ids: number[]) {
      calls.deletePrefs.push(ids);
      return ids.length;
    },
    async queueUserSync(userId: number) {
      calls.syncUsers.push(userId);
    },
  };
}

describe('db/operations/retentionExecution', () => {
  it('builds retention records and preference category map from export bundle', () => {
    const { records, preferenceCategoryById } = buildRetentionRecordsFromExportBundle(bundle());
    expect(records).toHaveLength(3);
    expect(records.some((record) => record.dataset === 'ingestion_events')).toBe(true);
    expect(preferenceCategoryById.get('501')).toBe('other_ingestion');
  });

  it('returns planned summary in dry-run mode without calling adapter mutations', async () => {
    const adapter = adapterMocks();
    const result = await executeRetentionPlanForUser(7, {
      dryRun: true,
      now: new Date('2026-02-28T00:00:00.000Z'),
      exportBundle: bundle(),
      adapter,
      purgeRules: [
        { dataset: 'ingestion_events', deleteAfterDays: 365, redactRawPayloadAfterDays: 30 },
        { dataset: 'consent_audit_events', deleteAfterDays: null, redactRawPayloadAfterDays: null },
        { dataset: 'user_preferences', deleteAfterDays: 0, redactRawPayloadAfterDays: null },
      ],
    });

    expect(result.dryRun).toBe(true);
    expect(result.planned.deleted.ingestionEvents).toBe(1);
    expect(result.planned.redactedIngestionEvents).toBe(1);
    expect(result.planned.deleted.preferences).toBe(1);
    expect(adapter.calls.redactions).toHaveLength(0);
    expect(adapter.calls.deleteIngestion).toHaveLength(0);
    expect(adapter.calls.deletePrefs).toHaveLength(0);
    expect(adapter.calls.syncUsers).toHaveLength(0);
  });

  it('applies redact/delete batches through adapter in execution mode', async () => {
    const adapter = adapterMocks();
    const result = await executeRetentionPlanForUser(7, {
      dryRun: false,
      now: new Date('2026-02-28T00:00:00.000Z'),
      exportBundle: bundle(),
      adapter,
      purgeRules: [
        { dataset: 'ingestion_events', deleteAfterDays: 365, redactRawPayloadAfterDays: 30 },
        { dataset: 'consent_audit_events', deleteAfterDays: null, redactRawPayloadAfterDays: null },
        { dataset: 'user_preferences', deleteAfterDays: 0, redactRawPayloadAfterDays: null },
      ],
    });

    expect(result.dryRun).toBe(false);
    expect(adapter.calls.redactions).toEqual([[102]]);
    expect(adapter.calls.deleteIngestion).toEqual([[101]]);
    expect(adapter.calls.deleteConsent).toEqual([[]]);
    expect(adapter.calls.deletePrefs).toEqual([[501]]);
    expect(adapter.calls.syncUsers).toEqual([7]);
    expect(result.applied.redactedIngestionEvents).toBe(1);
    expect(result.applied.deleted.ingestionEvents).toBe(1);
    expect(result.applied.deleted.preferences).toBe(1);
  });
});
