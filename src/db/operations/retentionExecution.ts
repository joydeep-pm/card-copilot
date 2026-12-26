import {
  buildRetentionPurgePlan,
  type RetentionPolicyRule,
  type RetentionPurgePlan,
  type RetentionRecordInput,
} from '@/privacy/retentionPolicy';
import {
  buildRetentionExecutionBatchPlan,
  type RetentionExecutionBatchPlan,
} from '@/privacy/retentionExecutionBatches';
import {
  summarizeRetentionDeletionPlan,
  type RetentionDeletionPlanSummary,
  type RetentionPreferenceCategory,
} from '@/privacy/retentionDeletionExecution';
import {
  type UserDataPreferenceExportRow,
  type UserIngestedDataExportBundle,
} from '@/db/operations/userDataControls';

export interface RetentionExecutionDbAdapter {
  redactIngestionRawPayloads(ids: number[]): Promise<number>;
  deleteIngestionEvents(ids: number[]): Promise<number>;
  deleteConsentAuditEvents(ids: number[]): Promise<number>;
  deletePreferences(ids: number[]): Promise<number>;
  queueUserSync(userId: number): Promise<void>;
}

export interface ExecuteRetentionPlanOptions {
  dryRun?: boolean;
  now?: Date;
  purgeRules?: RetentionPolicyRule[];
  batchPlanOptions?: {
    redactBatchSize?: number;
    deleteBatchSize?: number;
    maxDeletePerRun?: number;
  };
  exportBundle?: UserIngestedDataExportBundle;
  adapter?: RetentionExecutionDbAdapter;
}

export interface ExecuteRetentionPlanResult {
  userId: number;
  dryRun: boolean;
  blocked: boolean;
  generatedAt: string;
  purgePlan: RetentionPurgePlan;
  batchPlan: RetentionExecutionBatchPlan;
  planned: RetentionDeletionPlanSummary;
  applied: {
    redactedIngestionEvents: number;
    deleted: {
      ingestionEvents: number;
      consentAuditEvents: number;
      preferences: number;
    };
  };
  warnings: string[];
}

function toNumericIds(values: string[]): number[] {
  const out = new Set<number>();
  for (const value of values) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) continue;
    const id = Math.floor(parsed);
    if (id > 0) out.add(id);
  }
  return [...out];
}

function mapPreferenceCategory(
  row: UserDataPreferenceExportRow
): RetentionPreferenceCategory | null {
  if (row.category === 'transaction_history') return row.category;
  if (row.category === 'favorites') return row.category;
  if (row.category === 'recents') return row.category;
  if (row.category === 'connector_state') return row.category;
  if (row.category === 'consent') return row.category;
  if (row.category === 'other_ingestion') return row.category;
  return null;
}

export function buildRetentionRecordsFromExportBundle(
  bundle: UserIngestedDataExportBundle
): { records: RetentionRecordInput[]; preferenceCategoryById: Map<string, RetentionPreferenceCategory> } {
  const preferenceCategoryById = new Map<string, RetentionPreferenceCategory>();
  for (const row of bundle.preferences) {
    const category = mapPreferenceCategory(row);
    if (!category) continue;
    preferenceCategoryById.set(String(row.id), category);
  }

  const records: RetentionRecordInput[] = [
    ...bundle.ingestionEvents.map((row) => ({
      id: String(row.id ?? ''),
      dataset: 'ingestion_events' as const,
      createdAt: typeof row.createdAt === 'string' ? row.createdAt : bundle.exportedAt,
      hasRawPayload: Boolean(row.rawPayload),
    })),
    ...bundle.consentAuditEvents.map((row) => ({
      id: String(row.id ?? ''),
      dataset: 'consent_audit_events' as const,
      createdAt: typeof row.createdAt === 'string' ? row.createdAt : bundle.exportedAt,
    })),
    ...bundle.preferences.map((row) => ({
      id: String(row.id),
      dataset: 'user_preferences' as const,
      createdAt: bundle.exportedAt,
      category: row.category,
    })),
  ];

  return { records, preferenceCategoryById };
}

function defaultAdapter(): RetentionExecutionDbAdapter {
  return {
    async redactIngestionRawPayloads(ids: number[]) {
      if (ids.length === 0) return 0;
      const [{ inArray }, { db }, { ingestionEvents }] = await Promise.all([
        import('drizzle-orm'),
        import('@/db/client'),
        import('@/db/schema'),
      ]);
      await db
        .update(ingestionEvents)
        .set({ rawPayload: null, updatedAt: new Date() })
        .where(inArray(ingestionEvents.id, ids));
      return ids.length;
    },
    async deleteIngestionEvents(ids: number[]) {
      if (ids.length === 0) return 0;
      const [{ inArray }, { db }, { ingestionEvents }] = await Promise.all([
        import('drizzle-orm'),
        import('@/db/client'),
        import('@/db/schema'),
      ]);
      await db
        .delete(ingestionEvents)
        .where(inArray(ingestionEvents.id, ids));
      return ids.length;
    },
    async deleteConsentAuditEvents(ids: number[]) {
      if (ids.length === 0) return 0;
      const [{ inArray }, { db }, { consentAuditEvents }] = await Promise.all([
        import('drizzle-orm'),
        import('@/db/client'),
        import('@/db/schema'),
      ]);
      await db
        .delete(consentAuditEvents)
        .where(inArray(consentAuditEvents.id, ids));
      return ids.length;
    },
    async deletePreferences(ids: number[]) {
      if (ids.length === 0) return 0;
      const [{ inArray }, { db }, { userPreferences }] = await Promise.all([
        import('drizzle-orm'),
        import('@/db/client'),
        import('@/db/schema'),
      ]);
      await db
        .delete(userPreferences)
        .where(inArray(userPreferences.id, ids));
      return ids.length;
    },
    async queueUserSync(userId: number) {
      const { queueSupabaseUserSync } = await import('@/remote/sync');
      queueSupabaseUserSync(userId);
    },
  };
}

function isBlockedExportBundle(bundle: UserIngestedDataExportBundle): boolean {
  if (bundle.scopes.length > 0) return false;
  try {
    const parsed = JSON.parse(bundle.json) as Record<string, unknown>;
    return parsed.blocked === true;
  } catch {
    return false;
  }
}

export async function executeRetentionPlanForUser(
  userId: number,
  options: ExecuteRetentionPlanOptions = {}
): Promise<ExecuteRetentionPlanResult> {
  const now = options.now ?? new Date();
  const dryRun = options.dryRun ?? true;
  const bundle = options.exportBundle
    ?? (await (await import('@/db/operations/userDataControls')).exportUserIngestedData(userId, { includeRawPayload: true }));
  const blocked = isBlockedExportBundle(bundle);
  const { records, preferenceCategoryById } = buildRetentionRecordsFromExportBundle(bundle);
  const purgePlan = buildRetentionPurgePlan(records, { now, rules: options.purgeRules });
  const batchPlan = buildRetentionExecutionBatchPlan(purgePlan, options.batchPlanOptions);
  const planned = summarizeRetentionDeletionPlan(purgePlan, batchPlan, preferenceCategoryById);

  const result: ExecuteRetentionPlanResult = {
    userId,
    dryRun,
    blocked,
    generatedAt: now.toISOString(),
    purgePlan,
    batchPlan,
    planned,
    applied: {
      redactedIngestionEvents: 0,
      deleted: {
        ingestionEvents: 0,
        consentAuditEvents: 0,
        preferences: 0,
      },
    },
    warnings: [
      ...(blocked ? ['Retention execution blocked by active export enforcement policy.'] : []),
      ...batchPlan.warnings,
    ],
  };

  if (dryRun || blocked) {
    return result;
  }

  const actionById = new Map(purgePlan.actions.map((action) => [action.id, action]));
  const redactIds = toNumericIds(batchPlan.byAction.redact.flatMap((batch) => batch.itemIds));
  const deleteIds = batchPlan.byAction.delete.flatMap((batch) => batch.itemIds);

  const deleteIngestion: string[] = [];
  const deleteConsent: string[] = [];
  const deletePrefs: string[] = [];
  for (const id of deleteIds) {
    const action = actionById.get(id);
    if (!action || action.action !== 'delete') continue;
    if (action.dataset === 'ingestion_events') deleteIngestion.push(id);
    if (action.dataset === 'consent_audit_events') deleteConsent.push(id);
    if (action.dataset === 'user_preferences') deletePrefs.push(id);
  }

  const adapter = options.adapter ?? defaultAdapter();
  result.applied.redactedIngestionEvents = await adapter.redactIngestionRawPayloads(redactIds);
  result.applied.deleted.ingestionEvents = await adapter.deleteIngestionEvents(toNumericIds(deleteIngestion));
  result.applied.deleted.consentAuditEvents = await adapter.deleteConsentAuditEvents(toNumericIds(deleteConsent));
  result.applied.deleted.preferences = await adapter.deletePreferences(toNumericIds(deletePrefs));
  await adapter.queueUserSync(userId);

  return result;
}
