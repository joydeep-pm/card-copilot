import { desc, eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { ingestionEvents } from '@/db/schema';
import {
  buildParserAdaptationCandidatesFromEvents,
  type ParserAdaptationCandidate,
} from '@/remote/parsers/parserAdaptationSignals';
import {
  buildParserAdaptationPlan,
  type ParserAdaptationPlanItem,
} from '@/remote/parsers/parserAdaptationWorkflow';

export interface GetParserAdaptationCandidatesOptions {
  limit?: number;
  windowDays?: number;
}

export async function getParserAdaptationCandidates(
  userId: number,
  options: GetParserAdaptationCandidatesOptions = {}
): Promise<ParserAdaptationCandidate[]> {
  const limit = Math.max(20, Math.min(options.limit ?? 150, 1000));
  const windowDays = Math.max(1, Math.min(options.windowDays ?? 30, 180));
  const from = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);

  const rows = await db
    .select()
    .from(ingestionEvents)
    .where(eq(ingestionEvents.userId, userId))
    .orderBy(desc(ingestionEvents.updatedAt))
    .limit(limit);

  const filteredRows = rows.filter((row) => {
    const updatedAt = row.updatedAt instanceof Date ? row.updatedAt : new Date(row.updatedAt);
    return !Number.isNaN(updatedAt.getTime()) && updatedAt >= from;
  });

  return buildParserAdaptationCandidatesFromEvents(
    filteredRows.map((row) => ({
      id: row.id,
      source: row.source,
      parseStatus: row.parseStatus,
      merchantLabel: row.merchantLabel,
      merchantKey: row.merchantKey,
      channel: row.channel,
      metadata: row.metadata,
      parsedPayload: row.parsedPayload,
      parseNotes: row.parseNotes,
      updatedAt: row.updatedAt,
    }))
  );
}

export interface GetParserAdaptationPlanOptions extends GetParserAdaptationCandidatesOptions {
  planLimit?: number;
}

export async function getParserAdaptationPlan(
  userId: number,
  options: GetParserAdaptationPlanOptions = {}
): Promise<ParserAdaptationPlanItem[]> {
  const candidates = await getParserAdaptationCandidates(userId, options);
  return buildParserAdaptationPlan(candidates, {
    limit: options.planLimit ?? options.limit ?? 50,
  });
}
