import { ingestionEvents, merchants } from '@/db/schema';
import { normalizeMerchantKey } from '@/recommendation/merchantKey';
import type { ParserAdaptationPlanItem } from '@/remote/parsers/parserAdaptationWorkflow';

export interface ParserApplyLoopExecutionResult {
  generatedAt: string;
  gateStatus: 'pass' | 'warn' | 'fail' | 'missing';
  attempted: number;
  applied: number;
  skipped: number;
  aliasUpdates: number;
  eventAnnotations: number;
  skippedReasons: string[];
}

interface ParserApplyLoopAnnotation {
  planItemId: string;
  action: ParserAdaptationPlanItem['action'];
  outcome: 'applied' | 'skipped';
  reason: string;
  confidence: number;
}

export interface ParserApplyLoopAdapter {
  resolveMerchantForKey: (merchantKey: string) => Promise<{ id: number; searchAliases: unknown } | null>;
  upsertMerchantAlias: (merchantId: number, searchAliases: unknown, alias: string) => Promise<boolean>;
  annotateIngestionEvents: (
    userId: number,
    eventIds: number[],
    annotation: ParserApplyLoopAnnotation
  ) => Promise<number>;
}

function parseAliases(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((value): value is string => typeof value === 'string' && value.trim().length > 0);
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((value): value is string => typeof value === 'string' && value.trim().length > 0);
      }
    } catch {
      if (raw.trim().length > 0) return [raw];
    }
  }
  return [];
}

function defaultAdapter(now: Date): ParserApplyLoopAdapter {
  return {
    resolveMerchantForKey: async (merchantKey: string) => {
      const [{ db }] = await Promise.all([
        import('@/db/client'),
      ]);
      const rows = await db.select().from(merchants);
      for (const row of rows) {
        const nameKey = normalizeMerchantKey(row.name);
        if (nameKey === merchantKey) return { id: row.id, searchAliases: row.searchAliases };
        const aliases = parseAliases(row.searchAliases).map((alias) => normalizeMerchantKey(alias));
        if (aliases.includes(merchantKey)) return { id: row.id, searchAliases: row.searchAliases };
      }
      return null;
    },
    upsertMerchantAlias: async (merchantId: number, searchAliases: unknown, alias: string) => {
      const [{ db }, { eq }] = await Promise.all([
        import('@/db/client'),
        import('drizzle-orm'),
      ]);
      const aliases = parseAliases(searchAliases);
      const existingKeys = new Set(aliases.map((value) => normalizeMerchantKey(value)));
      const aliasKey = normalizeMerchantKey(alias);
      if (!aliasKey || existingKeys.has(aliasKey)) return false;
      const nextAliases = [...aliases, alias].slice(-60);
      await db
        .update(merchants)
        .set({ searchAliases: nextAliases })
        .where(eq(merchants.id, merchantId));
      return true;
    },
    annotateIngestionEvents: async (userId: number, eventIds: number[], annotation: ParserApplyLoopAnnotation) => {
      if (eventIds.length === 0) return 0;
      const [{ db }, { and, eq, inArray }] = await Promise.all([
        import('@/db/client'),
        import('drizzle-orm'),
      ]);
      const rows = await db
        .select()
        .from(ingestionEvents)
        .where(and(eq(ingestionEvents.userId, userId), inArray(ingestionEvents.id, eventIds)));

      let updates = 0;
      for (const row of rows) {
        const metadata =
          row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
            ? { ...(row.metadata as Record<string, unknown>) }
            : {};
        const history = Array.isArray(metadata.parserApplyLoopHistory)
          ? (metadata.parserApplyLoopHistory as unknown[])
          : [];
        const entry = {
          at: now.toISOString(),
          planItemId: annotation.planItemId,
          action: annotation.action,
          outcome: annotation.outcome,
          reason: annotation.reason,
          confidence: annotation.confidence,
        };
        await db
          .update(ingestionEvents)
          .set({
            metadata: {
              ...metadata,
              parserApplyLoop: entry,
              parserApplyLoopHistory: [...history, entry].slice(-20),
            },
            updatedAt: now,
          })
          .where(and(eq(ingestionEvents.id, row.id), eq(ingestionEvents.userId, userId)));
        updates += 1;
      }
      return updates;
    },
  };
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export async function applyParserAdaptationPlanExecution(input: {
  userId: number;
  adaptationPlan: ParserAdaptationPlanItem[];
  applyLoopGateStatus: 'pass' | 'warn' | 'fail' | 'missing';
  minConfidence?: number;
  now?: Date;
  adapter?: ParserApplyLoopAdapter;
}): Promise<ParserApplyLoopExecutionResult> {
  const now = input.now ?? new Date();
  const adapter = input.adapter ?? defaultAdapter(now);
  const minConfidence = Math.max(0.1, Math.min(input.minConfidence ?? 0.5, 0.99));
  const activeItems = input.adaptationPlan.filter((item) => item.action !== 'observe_only');

  let applied = 0;
  let skipped = 0;
  let aliasUpdates = 0;
  let eventAnnotations = 0;
  const skippedReasons: string[] = [];

  for (const item of activeItems) {
    let shouldApply = true;
    let reason = 'Applied via parser apply-loop.';

    if (input.applyLoopGateStatus === 'fail' || input.applyLoopGateStatus === 'missing') {
      shouldApply = false;
      reason = 'Apply-loop gate is not ready.';
    } else if (item.confidence < minConfidence) {
      shouldApply = false;
      reason = `Confidence below threshold (${Math.round(item.confidence * 100)}%).`;
    } else if (input.applyLoopGateStatus === 'warn' && item.priority !== 'high') {
      shouldApply = false;
      reason = 'Warn gate allows only high-priority auto application.';
    }

    if (shouldApply && item.action === 'merchant_alias_expansion') {
      const aliasToAdd =
        item.patchTemplate && typeof item.patchTemplate === 'object' && !Array.isArray(item.patchTemplate)
          ? Array.isArray((item.patchTemplate as Record<string, unknown>).aliasesToAdd)
            ? (((item.patchTemplate as Record<string, unknown>).aliasesToAdd as unknown[])
                .find((value): value is string => typeof value === 'string' && value.trim().length > 0) ?? item.merchantLabel)
            : item.merchantLabel
          : item.merchantLabel;
      const merchant = await adapter.resolveMerchantForKey(item.merchantKey);
      if (!merchant) {
        shouldApply = false;
        reason = 'No merchant catalog row matched for alias expansion.';
      } else {
        const aliasUpdated = await adapter.upsertMerchantAlias(merchant.id, merchant.searchAliases, aliasToAdd);
        if (aliasUpdated) aliasUpdates += 1;
      }
    }

    if (shouldApply) {
      applied += 1;
    } else {
      skipped += 1;
      skippedReasons.push(reason);
    }

    eventAnnotations += await adapter.annotateIngestionEvents(input.userId, item.sampleEventIds, {
      planItemId: item.id,
      action: item.action,
      outcome: shouldApply ? 'applied' : 'skipped',
      reason,
      confidence: item.confidence,
    });
  }

  if ((applied > 0 || eventAnnotations > 0 || aliasUpdates > 0) && !input.adapter) {
    const { queueSupabaseUserSync } = await import('@/remote/sync');
    queueSupabaseUserSync(input.userId);
  }

  return {
    generatedAt: now.toISOString(),
    gateStatus: input.applyLoopGateStatus,
    attempted: activeItems.length,
    applied,
    skipped,
    aliasUpdates,
    eventAnnotations,
    skippedReasons: unique(skippedReasons),
  };
}
