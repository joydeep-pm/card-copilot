export type RetentionDataset = 'ingestion_events' | 'consent_audit_events' | 'user_preferences';
export type RetentionAction = 'keep' | 'redact' | 'delete';

export interface RetentionRecordInput {
  id: string | number;
  dataset: RetentionDataset;
  createdAt: string | number | Date;
  category?: string | null;
  hasRawPayload?: boolean;
  legalHold?: boolean;
}

export interface RetentionPolicyRule {
  dataset: RetentionDataset;
  deleteAfterDays: number | null;
  redactRawPayloadAfterDays: number | null;
}

export interface RetentionPlanRecord {
  id: string;
  dataset: RetentionDataset;
  ageDays: number;
  action: RetentionAction;
  reason: string;
}

export interface RetentionPurgePlan {
  generatedAt: number;
  totals: {
    total: number;
    keep: number;
    redact: number;
    delete: number;
  };
  byDataset: Record<RetentionDataset, { total: number; keep: number; redact: number; delete: number }>;
  actions: RetentionPlanRecord[];
}

export const DEFAULT_RETENTION_RULES: RetentionPolicyRule[] = [
  { dataset: 'ingestion_events', deleteAfterDays: 365, redactRawPayloadAfterDays: 30 },
  { dataset: 'consent_audit_events', deleteAfterDays: null, redactRawPayloadAfterDays: null },
  { dataset: 'user_preferences', deleteAfterDays: null, redactRawPayloadAfterDays: null },
];

function toMillis(value: string | number | Date): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  return Date.parse(value);
}

function normalizeId(value: string | number): string {
  return String(value).trim();
}

export function buildRetentionPurgePlan(
  records: RetentionRecordInput[],
  options?: { now?: Date; rules?: RetentionPolicyRule[] }
): RetentionPurgePlan {
  const nowMs = (options?.now ?? new Date()).getTime();
  const ruleMap = new Map<RetentionDataset, RetentionPolicyRule>();
  (options?.rules ?? DEFAULT_RETENTION_RULES).forEach((rule) => {
    ruleMap.set(rule.dataset, rule);
  });

  const byDataset: RetentionPurgePlan['byDataset'] = {
    ingestion_events: { total: 0, keep: 0, redact: 0, delete: 0 },
    consent_audit_events: { total: 0, keep: 0, redact: 0, delete: 0 },
    user_preferences: { total: 0, keep: 0, redact: 0, delete: 0 },
  };

  const actions: RetentionPlanRecord[] = records.map((record) => {
    const rule = ruleMap.get(record.dataset) ?? {
      dataset: record.dataset,
      deleteAfterDays: null,
      redactRawPayloadAfterDays: null,
    };
    const ageDays = Math.max(0, Math.floor((nowMs - toMillis(record.createdAt)) / 86400000));

    let action: RetentionAction = 'keep';
    let reason = 'within_retention_window';

    if (record.legalHold) {
      action = 'keep';
      reason = 'legal_hold';
    } else if (rule.deleteAfterDays != null && ageDays >= rule.deleteAfterDays) {
      action = 'delete';
      reason = 'age_exceeds_delete_window';
    } else if (
      record.dataset === 'ingestion_events' &&
      record.hasRawPayload &&
      rule.redactRawPayloadAfterDays != null &&
      ageDays >= rule.redactRawPayloadAfterDays
    ) {
      action = 'redact';
      reason = 'raw_payload_retention_window_elapsed';
    }

    byDataset[record.dataset].total += 1;
    byDataset[record.dataset][action] += 1;

    return {
      id: normalizeId(record.id),
      dataset: record.dataset,
      ageDays,
      action,
      reason,
    };
  });

  const sortedActions = actions.sort((a, b) => {
    const actionWeight = { delete: 3, redact: 2, keep: 1 };
    const byAction = actionWeight[b.action] - actionWeight[a.action];
    if (byAction !== 0) return byAction;
    return b.ageDays - a.ageDays;
  });

  return {
    generatedAt: nowMs,
    totals: {
      total: sortedActions.length,
      keep: sortedActions.filter((x) => x.action === 'keep').length,
      redact: sortedActions.filter((x) => x.action === 'redact').length,
      delete: sortedActions.filter((x) => x.action === 'delete').length,
    },
    byDataset,
    actions: sortedActions,
  };
}

