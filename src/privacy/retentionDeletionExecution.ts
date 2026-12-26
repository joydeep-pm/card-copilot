import type { RetentionPurgePlan } from '@/privacy/retentionPolicy';
import type { RetentionExecutionBatchPlan } from '@/privacy/retentionExecutionBatches';

export type RetentionPreferenceCategory =
  | 'transaction_history'
  | 'favorites'
  | 'recents'
  | 'connector_state'
  | 'consent'
  | 'other_ingestion';

export type RetentionPreferenceBreakdown = Record<RetentionPreferenceCategory, number>;

export interface RetentionDeletionPlanSummary {
  deleted: {
    ingestionEvents: number;
    consentAuditEvents: number;
    preferences: number;
  };
  redactedIngestionEvents: number;
  preferenceBreakdown: RetentionPreferenceBreakdown;
  deferredDeleteItems: number;
}

export function createEmptyRetentionPreferenceBreakdown(): RetentionPreferenceBreakdown {
  return {
    transaction_history: 0,
    favorites: 0,
    recents: 0,
    connector_state: 0,
    consent: 0,
    other_ingestion: 0,
  };
}

export function summarizeRetentionDeletionPlan(
  purgePlan: RetentionPurgePlan,
  batchPlan: RetentionExecutionBatchPlan,
  preferenceCategoryById: Map<string, RetentionPreferenceCategory>
): RetentionDeletionPlanSummary {
  const deleteBatchIds = new Set(batchPlan.byAction.delete.flatMap((batch) => batch.itemIds));
  const redactBatchIds = new Set(batchPlan.byAction.redact.flatMap((batch) => batch.itemIds));

  const summary: RetentionDeletionPlanSummary = {
    deleted: {
      ingestionEvents: 0,
      consentAuditEvents: 0,
      preferences: 0,
    },
    redactedIngestionEvents: 0,
    preferenceBreakdown: createEmptyRetentionPreferenceBreakdown(),
    deferredDeleteItems: Math.max(0, purgePlan.totals.delete - batchPlan.totals.deleteItems),
  };

  purgePlan.actions.forEach((action) => {
    if (action.action === 'delete' && deleteBatchIds.has(action.id)) {
      if (action.dataset === 'ingestion_events') summary.deleted.ingestionEvents += 1;
      if (action.dataset === 'consent_audit_events') summary.deleted.consentAuditEvents += 1;
      if (action.dataset === 'user_preferences') {
        summary.deleted.preferences += 1;
        const category = preferenceCategoryById.get(action.id);
        if (category) summary.preferenceBreakdown[category] += 1;
      }
    }
    if (action.action === 'redact' && redactBatchIds.has(action.id) && action.dataset === 'ingestion_events') {
      summary.redactedIngestionEvents += 1;
    }
  });

  return summary;
}

