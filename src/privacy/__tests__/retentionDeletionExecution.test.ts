import { summarizeRetentionDeletionPlan } from '@/privacy/retentionDeletionExecution';
import type { RetentionPurgePlan } from '@/privacy/retentionPolicy';
import type { RetentionExecutionBatchPlan } from '@/privacy/retentionExecutionBatches';

describe('summarizeRetentionDeletionPlan', () => {
  it('counts only actions included in execution batches and tracks deferred deletes', () => {
    const purgePlan: RetentionPurgePlan = {
      generatedAt: Date.now(),
      totals: {
        total: 6,
        keep: 1,
        redact: 1,
        delete: 4,
      },
      byDataset: {
        ingestion_events: { total: 3, keep: 0, redact: 1, delete: 2 },
        consent_audit_events: { total: 1, keep: 0, redact: 0, delete: 1 },
        user_preferences: { total: 2, keep: 1, redact: 0, delete: 1 },
      },
      actions: [
        { id: '1', dataset: 'ingestion_events', ageDays: 400, action: 'delete', reason: 'old' },
        { id: '2', dataset: 'ingestion_events', ageDays: 20, action: 'redact', reason: 'raw_retention' },
        { id: '3', dataset: 'consent_audit_events', ageDays: 600, action: 'delete', reason: 'old' },
        { id: '4', dataset: 'user_preferences', ageDays: 600, action: 'delete', reason: 'old' },
        { id: '5', dataset: 'ingestion_events', ageDays: 401, action: 'delete', reason: 'old' },
        { id: '6', dataset: 'user_preferences', ageDays: 5, action: 'keep', reason: 'within_window' },
      ],
    };

    const batchPlan: RetentionExecutionBatchPlan = {
      generatedAt: Date.now(),
      totals: {
        redactItems: 1,
        deleteItems: 3,
        batches: 2,
      },
      byAction: {
        redact: [{ id: 'redact-1', action: 'redact', dataset: 'ingestion_events', itemIds: ['2'], size: 1 }],
        delete: [{ id: 'delete-1', action: 'delete', dataset: 'mixed', itemIds: ['1', '3', '4'], size: 3 }],
      },
      warnings: ['Delete actions capped at 3 items for this run (1 deferred).'],
    };

    const summary = summarizeRetentionDeletionPlan(
      purgePlan,
      batchPlan,
      new Map([
        ['4', 'favorites'],
        ['6', 'recents'],
      ])
    );

    expect(summary.deleted).toEqual({
      ingestionEvents: 1,
      consentAuditEvents: 1,
      preferences: 1,
    });
    expect(summary.redactedIngestionEvents).toBe(1);
    expect(summary.preferenceBreakdown.favorites).toBe(1);
    expect(summary.preferenceBreakdown.recents).toBe(0);
    expect(summary.deferredDeleteItems).toBe(1);
  });

  it('ignores unmapped preference categories safely', () => {
    const purgePlan: RetentionPurgePlan = {
      generatedAt: Date.now(),
      totals: { total: 1, keep: 0, redact: 0, delete: 1 },
      byDataset: {
        ingestion_events: { total: 0, keep: 0, redact: 0, delete: 0 },
        consent_audit_events: { total: 0, keep: 0, redact: 0, delete: 0 },
        user_preferences: { total: 1, keep: 0, redact: 0, delete: 1 },
      },
      actions: [{ id: '99', dataset: 'user_preferences', ageDays: 500, action: 'delete', reason: 'old' }],
    };
    const batchPlan: RetentionExecutionBatchPlan = {
      generatedAt: Date.now(),
      totals: { redactItems: 0, deleteItems: 1, batches: 1 },
      byAction: {
        redact: [],
        delete: [{ id: 'delete-1', action: 'delete', dataset: 'user_preferences', itemIds: ['99'], size: 1 }],
      },
      warnings: [],
    };

    const summary = summarizeRetentionDeletionPlan(purgePlan, batchPlan, new Map());
    expect(summary.deleted.preferences).toBe(1);
    expect(Object.values(summary.preferenceBreakdown).every((count) => count === 0)).toBe(true);
  });
});

