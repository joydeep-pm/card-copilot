import type { RetentionPurgePlan } from '@/privacy/retentionPolicy';

export interface RetentionExecutionBatch {
  id: string;
  action: 'redact' | 'delete';
  dataset: 'ingestion_events' | 'consent_audit_events' | 'user_preferences' | 'mixed';
  itemIds: string[];
  size: number;
}

export interface RetentionExecutionBatchPlan {
  generatedAt: number;
  totals: {
    redactItems: number;
    deleteItems: number;
    batches: number;
  };
  byAction: {
    redact: RetentionExecutionBatch[];
    delete: RetentionExecutionBatch[];
  };
  warnings: string[];
}

function chunk<T>(items: T[], size: number): T[][] {
  if (size <= 0) return [items];
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export function buildRetentionExecutionBatchPlan(
  purgePlan: RetentionPurgePlan,
  options?: { redactBatchSize?: number; deleteBatchSize?: number; maxDeletePerRun?: number }
): RetentionExecutionBatchPlan {
  const redactBatchSize = Math.max(1, Math.min(options?.redactBatchSize ?? 200, 5000));
  const deleteBatchSize = Math.max(1, Math.min(options?.deleteBatchSize ?? 100, 5000));
  const maxDeletePerRun = Math.max(1, Math.min(options?.maxDeletePerRun ?? 1000, 20000));

  const redactRecords = purgePlan.actions.filter((x) => x.action === 'redact');
  const deleteRecords = purgePlan.actions.filter((x) => x.action === 'delete');
  const warnings: string[] = [];

  const cappedDeleteRecords = deleteRecords.slice(0, maxDeletePerRun);
  if (deleteRecords.length > maxDeletePerRun) {
    warnings.push(`Delete actions capped at ${maxDeletePerRun} items for this run (${deleteRecords.length - maxDeletePerRun} deferred).`);
  }

  const toBatches = (
    records: typeof purgePlan.actions,
    action: 'redact' | 'delete',
    batchSize: number
  ): RetentionExecutionBatch[] => {
    return chunk(records, batchSize).map((group, index) => {
      const uniqueDatasets = [...new Set(group.map((r) => r.dataset))];
      const dataset = uniqueDatasets.length === 1 ? uniqueDatasets[0] : 'mixed';
      return {
        id: `${action}-${index + 1}`,
        action,
        dataset,
        itemIds: group.map((r) => r.id),
        size: group.length,
      };
    });
  };

  const redactBatches = toBatches(redactRecords, 'redact', redactBatchSize);
  const deleteBatches = toBatches(cappedDeleteRecords, 'delete', deleteBatchSize);

  return {
    generatedAt: Date.now(),
    totals: {
      redactItems: redactRecords.length,
      deleteItems: cappedDeleteRecords.length,
      batches: redactBatches.length + deleteBatches.length,
    },
    byAction: {
      redact: redactBatches,
      delete: deleteBatches,
    },
    warnings,
  };
}
