import { buildRetentionExecutionBatchPlan } from '@/privacy/retentionExecutionBatches';
import type { RetentionPurgePlan } from '@/privacy/retentionPolicy';

const basePlan: RetentionPurgePlan = {
  generatedAt: 1,
  totals: { total: 6, keep: 1, redact: 2, delete: 3 },
  byDataset: {
    ingestion_events: { total: 4, keep: 1, redact: 2, delete: 1 },
    consent_audit_events: { total: 1, keep: 0, redact: 0, delete: 1 },
    user_preferences: { total: 1, keep: 0, redact: 0, delete: 1 },
  },
  actions: [
    { id: 'd1', dataset: 'ingestion_events', ageDays: 400, action: 'delete', reason: 'age_exceeds_delete_window' },
    { id: 'd2', dataset: 'consent_audit_events', ageDays: 500, action: 'delete', reason: 'x' },
    { id: 'd3', dataset: 'user_preferences', ageDays: 500, action: 'delete', reason: 'x' },
    { id: 'r1', dataset: 'ingestion_events', ageDays: 60, action: 'redact', reason: 'raw_payload_retention_window_elapsed' },
    { id: 'r2', dataset: 'ingestion_events', ageDays: 45, action: 'redact', reason: 'raw_payload_retention_window_elapsed' },
    { id: 'k1', dataset: 'ingestion_events', ageDays: 5, action: 'keep', reason: 'within_retention_window' },
  ],
};

describe('privacy/retentionExecutionBatches', () => {
  it('chunks redact/delete actions into execution batches', () => {
    const plan = buildRetentionExecutionBatchPlan(basePlan, { redactBatchSize: 1, deleteBatchSize: 2 });
    expect(plan.totals.redactItems).toBe(2);
    expect(plan.byAction.redact).toHaveLength(2);
    expect(plan.byAction.delete).toHaveLength(2);
    expect(plan.byAction.delete[0].dataset).toBe('mixed');
    expect(plan.byAction.delete[1].dataset).toBe('user_preferences');
  });

  it('caps delete actions per run and reports a warning', () => {
    const plan = buildRetentionExecutionBatchPlan(basePlan, { maxDeletePerRun: 2, deleteBatchSize: 10 });
    expect(plan.totals.deleteItems).toBe(2);
    expect(plan.warnings[0]).toContain('capped');
  });
});
