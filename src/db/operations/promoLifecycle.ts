import { buildPromoLifecycleAuditReport, type PromoLifecycleAuditReport } from '@/remote/connectors/promoLifecycleAudit';
import { listIngestionEvents, type ListIngestionEventsFilters } from '@/db/operations/ingestionEvents';

export interface PromoLifecycleAuditFilters {
  source?: string;
  from?: Date;
  to?: Date;
  limit?: number;
  now?: Date;
  expiringSoonDays?: number;
}

function inferEventKind(row: { parseStatus: string; metadata: unknown; parsedPayload: unknown }): string {
  const metadataNormalized =
    row.metadata && typeof row.metadata === 'object' && (row.metadata as Record<string, unknown>).normalized
      ? ((row.metadata as { normalized?: { eventKind?: unknown } }).normalized?.eventKind ?? '')
      : '';
  const payloadKind =
    row.parsedPayload && typeof row.parsedPayload === 'object'
      ? ((row.parsedPayload as { eventKind?: unknown }).eventKind ?? '')
      : '';
  const candidate = String(metadataNormalized || payloadKind).toLowerCase();
  if (candidate === 'promo' || candidate === 'transaction' || candidate === 'statement') return candidate;
  return row.parseStatus === 'parsed' ? 'transaction' : 'unknown';
}

export async function getPromoLifecycleAuditForUser(
  userId: number,
  filters: PromoLifecycleAuditFilters = {}
): Promise<PromoLifecycleAuditReport> {
  const rows = await listIngestionEvents(userId, {
    source: filters.source,
    from: filters.from,
    to: filters.to,
    limit: Math.max(1, Math.min(filters.limit ?? 500, 2000)),
  } satisfies ListIngestionEventsFilters);

  const events = rows.map((row) => ({
    source: row.source,
    eventKind: inferEventKind(row),
    parseStatus: row.parseStatus,
    eventTimestamp: row.eventTimestamp,
    metadata:
      row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
        ? (row.metadata as Record<string, unknown>)
        : null,
    parsedPayload:
      row.parsedPayload && typeof row.parsedPayload === 'object' && !Array.isArray(row.parsedPayload)
        ? (row.parsedPayload as Record<string, unknown>)
        : null,
  }));

  return buildPromoLifecycleAuditReport(events, {
    now: filters.now,
    expiringSoonDays: filters.expiringSoonDays,
  });
}
