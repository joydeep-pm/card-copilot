import { and, desc, eq, gt, gte, inArray, isNotNull, lte } from 'drizzle-orm';
import { db } from '@/db/client';
import { ingestionEvents } from '@/db/schema';
import { queueSupabaseUserSync } from '@/remote/sync';
import { normalizeMerchantKey } from '@/recommendation/merchantKey';

export type IngestionParseStatus = 'parsed' | 'ambiguous' | 'failed';
export type IngestionEventKind = 'transaction' | 'statement' | 'promo' | 'unknown';
export type IngestionChannel = 'online' | 'offline' | 'upi' | 'app' | 'any';

export interface CreateIngestionEventInput {
  userId: number;
  source: string;
  sourceEventId?: string | null;
  parseStatus: IngestionParseStatus;
  merchantKey?: string | null;
  merchantLabel?: string | null;
  channel?: string;
  amount?: number | null;
  currency?: string;
  eventTimestamp?: Date | null;
  rawPayload?: Record<string, unknown> | null;
  parsedPayload?: Record<string, unknown> | null;
  parseNotes?: string | null;
  parseError?: string | null;
  metadata?: Record<string, unknown> | null;
  eventKind?: IngestionEventKind;
}

export interface ListIngestionEventsFilters {
  statuses?: IngestionParseStatus[];
  source?: string;
  from?: Date;
  to?: Date;
  limit?: number;
}

export interface UpdateIngestionEventInput {
  parseStatus?: IngestionParseStatus;
  merchantKey?: string | null;
  merchantLabel?: string | null;
  channel?: string;
  amount?: number | null;
  currency?: string;
  eventTimestamp?: Date | null;
  parsedPayload?: Record<string, unknown> | null;
  parseNotes?: string | null;
  parseError?: string | null;
  metadata?: Record<string, unknown> | null;
  eventKind?: IngestionEventKind;
}

export interface ListPostTransactionFeedFilters {
  source?: string;
  from?: Date;
  to?: Date;
  limit?: number;
}

export interface IngestionQualityMetrics {
  total: number;
  parsed: number;
  ambiguous: number;
  failed: number;
  reviewed: number;
  accepted: number;
  edited: number;
  rejected: number;
  parseFailureRatePct: number;
  reviewCoveragePct: number;
}

function normalizeSource(raw: string): string {
  const value = raw.trim().toLowerCase();
  if (!value) return 'manual';
  if (value.includes('gmail') || value.includes('google')) return 'gmail';
  if (value.includes('sms')) return 'sms';
  if (value.includes('import')) return 'import';
  if (value.includes('manual')) return 'manual';
  return value;
}

function normalizeParseStatus(raw: IngestionParseStatus): IngestionParseStatus {
  if (raw === 'parsed') return raw;
  if (raw === 'failed') return raw;
  return 'ambiguous';
}

function normalizeChannel(raw?: string): IngestionChannel {
  const value = (raw ?? '').trim().toLowerCase();
  if (!value) return 'any';
  if (['upi'].includes(value)) return 'upi';
  if (['online', 'ecom', 'e-commerce', 'web'].includes(value)) return 'online';
  if (['app', 'in_app', 'in-app'].includes(value)) return 'app';
  if (['offline', 'pos', 'in_store', 'in-store', 'swipe', 'terminal'].includes(value)) return 'offline';
  return 'any';
}

function normalizeCurrency(raw?: string): string {
  const value = (raw ?? 'INR').trim().toUpperCase();
  if (!value) return 'INR';
  return value.slice(0, 8);
}

function normalizeAmount(raw?: number | null): number | null {
  if (typeof raw !== 'number') return null;
  if (!Number.isFinite(raw) || raw <= 0) return null;
  return Math.round(raw * 100) / 100;
}

function normalizeEventKind(raw?: IngestionEventKind): IngestionEventKind {
  if (raw === 'transaction') return raw;
  if (raw === 'statement') return raw;
  if (raw === 'promo') return raw;
  if (raw === 'unknown') return raw;
  return 'unknown';
}

function normalizeMerchant(merchantLabel?: string | null, merchantKey?: string | null) {
  const label = merchantLabel?.trim() || null;
  const keyFromLabel = label ? normalizeMerchantKey(label) : '';
  const normalizedExplicitKey = merchantKey?.trim() ? normalizeMerchantKey(merchantKey) : '';
  const key = normalizedExplicitKey || keyFromLabel || null;
  return { merchantLabel: label, merchantKey: key };
}

function buildNormalizedMetadata(
  metadata: Record<string, unknown> | null | undefined,
  eventKind: IngestionEventKind,
  channel: IngestionChannel
) {
  const safeMetadata =
    metadata && typeof metadata === 'object' && !Array.isArray(metadata)
      ? { ...metadata }
      : {};
  return {
    ...safeMetadata,
    normalized: {
      ...(typeof safeMetadata.normalized === 'object' && safeMetadata.normalized
        ? (safeMetadata.normalized as Record<string, unknown>)
        : {}),
      version: 'ico-16-v1',
      eventKind,
      channel,
    },
  };
}

function inferEventKindFromRow(row: {
  metadata?: unknown;
  parsedPayload?: unknown;
  parseStatus: string;
}) {
  const metadataKind =
    row.metadata &&
    typeof row.metadata === 'object' &&
    (row.metadata as Record<string, unknown>).normalized &&
    typeof (row.metadata as Record<string, unknown>).normalized === 'object'
      ? ((row.metadata as { normalized?: { eventKind?: string } }).normalized?.eventKind ?? '')
      : '';
  const payloadKind =
    row.parsedPayload && typeof row.parsedPayload === 'object'
      ? ((row.parsedPayload as { eventKind?: string }).eventKind ?? '')
      : '';
  const candidate = String(metadataKind || payloadKind).toLowerCase();
  if (candidate === 'transaction' || candidate === 'statement' || candidate === 'promo') {
    return candidate as IngestionEventKind;
  }
  return row.parseStatus === 'parsed' ? 'transaction' : 'unknown';
}

export async function createIngestionEvent(input: CreateIngestionEventInput) {
  const now = new Date();
  const parseStatus = normalizeParseStatus(input.parseStatus);
  const channel = normalizeChannel(input.channel);
  const eventKind = normalizeEventKind(input.eventKind);
  const merchant = normalizeMerchant(input.merchantLabel, input.merchantKey);
  const amount = normalizeAmount(input.amount);
  const metadata = buildNormalizedMetadata(input.metadata, eventKind, channel);

  const [row] = await db
    .insert(ingestionEvents)
    .values({
      userId: input.userId,
      source: normalizeSource(input.source),
      sourceEventId: input.sourceEventId ?? null,
      parseStatus,
      merchantKey: merchant.merchantKey,
      merchantLabel: merchant.merchantLabel,
      channel,
      amount,
      currency: normalizeCurrency(input.currency),
      eventTimestamp: input.eventTimestamp ?? null,
      rawPayload: input.rawPayload ?? null,
      parsedPayload: {
        ...(input.parsedPayload ?? {}),
        eventKind,
      },
      parseNotes: input.parseNotes ?? null,
      parseError: input.parseError ?? null,
      metadata,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  queueSupabaseUserSync(input.userId);
  return row;
}

export async function listIngestionEvents(userId: number, filters: ListIngestionEventsFilters = {}) {
  const predicates = [eq(ingestionEvents.userId, userId)];

  if (filters.statuses && filters.statuses.length > 0) {
    predicates.push(inArray(ingestionEvents.parseStatus, filters.statuses));
  }
  if (filters.source) {
    predicates.push(eq(ingestionEvents.source, filters.source));
  }
  if (filters.from) {
    predicates.push(gte(ingestionEvents.createdAt, filters.from));
  }
  if (filters.to) {
    predicates.push(lte(ingestionEvents.createdAt, filters.to));
  }

  const limit = Math.max(1, Math.min(filters.limit ?? 100, 500));

  return db
    .select()
    .from(ingestionEvents)
    .where(and(...predicates))
    .orderBy(desc(ingestionEvents.eventTimestamp), desc(ingestionEvents.createdAt))
    .limit(limit);
}

export async function updateIngestionEvent(userId: number, eventId: number, input: UpdateIngestionEventInput) {
  const channel = typeof input.channel === 'undefined' ? undefined : normalizeChannel(input.channel);
  const parseStatus =
    typeof input.parseStatus === 'undefined' ? undefined : normalizeParseStatus(input.parseStatus);
  const eventKind = typeof input.eventKind === 'undefined' ? undefined : normalizeEventKind(input.eventKind);
  const merchant =
    typeof input.merchantKey === 'undefined' && typeof input.merchantLabel === 'undefined'
      ? undefined
      : normalizeMerchant(input.merchantLabel, input.merchantKey);

  const metadata =
    typeof input.metadata === 'undefined'
      ? undefined
      : buildNormalizedMetadata(input.metadata, eventKind ?? 'unknown', channel ?? 'any');

  const [row] = await db
    .update(ingestionEvents)
    .set({
      ...(typeof parseStatus === 'undefined' ? {} : { parseStatus }),
      ...(typeof merchant === 'undefined' ? {} : { merchantKey: merchant.merchantKey }),
      ...(typeof merchant === 'undefined' ? {} : { merchantLabel: merchant.merchantLabel }),
      ...(typeof channel === 'undefined' ? {} : { channel }),
      ...(typeof input.amount === 'undefined' ? {} : { amount: normalizeAmount(input.amount) }),
      ...(typeof input.currency === 'undefined' ? {} : { currency: normalizeCurrency(input.currency) }),
      ...(typeof input.eventTimestamp === 'undefined' ? {} : { eventTimestamp: input.eventTimestamp }),
      ...(typeof input.parsedPayload === 'undefined'
        ? {}
        : {
            parsedPayload: {
              ...(input.parsedPayload ?? {}),
              ...(eventKind ? { eventKind } : {}),
            },
          }),
      ...(typeof input.parseNotes === 'undefined' ? {} : { parseNotes: input.parseNotes }),
      ...(typeof input.parseError === 'undefined' ? {} : { parseError: input.parseError }),
      ...(typeof metadata === 'undefined' ? {} : { metadata }),
      updatedAt: new Date(),
    })
    .where(and(eq(ingestionEvents.id, eventId), eq(ingestionEvents.userId, userId)))
    .returning();

  if (row) {
    queueSupabaseUserSync(userId);
  }

  return row ?? null;
}

export async function listPostTransactionFeed(userId: number, filters: ListPostTransactionFeedFilters = {}) {
  const predicates = [
    eq(ingestionEvents.userId, userId),
    eq(ingestionEvents.parseStatus, 'parsed'),
    isNotNull(ingestionEvents.amount),
    gt(ingestionEvents.amount, 0),
  ];

  if (filters.source) {
    predicates.push(eq(ingestionEvents.source, normalizeSource(filters.source)));
  }
  if (filters.from) {
    predicates.push(gte(ingestionEvents.eventTimestamp, filters.from));
  }
  if (filters.to) {
    predicates.push(lte(ingestionEvents.eventTimestamp, filters.to));
  }

  const limit = Math.max(1, Math.min(filters.limit ?? 100, 500));

  const rows = await db
    .select()
    .from(ingestionEvents)
    .where(and(...predicates))
    .orderBy(desc(ingestionEvents.eventTimestamp), desc(ingestionEvents.createdAt))
    .limit(limit);

  return rows
    .filter((row) => inferEventKindFromRow(row) === 'transaction')
    .map((row) => ({
      ...row,
      source: normalizeSource(row.source),
      channel: normalizeChannel(row.channel),
      currency: normalizeCurrency(row.currency),
      amount: normalizeAmount(row.amount) ?? 0,
      eventKind: inferEventKindFromRow(row),
    }));
}

export async function getIngestionQualityMetrics(
  userId: number,
  filters: { from?: Date; to?: Date } = {}
): Promise<IngestionQualityMetrics> {
  const predicates = [eq(ingestionEvents.userId, userId)];
  if (filters.from) {
    predicates.push(gte(ingestionEvents.createdAt, filters.from));
  }
  if (filters.to) {
    predicates.push(lte(ingestionEvents.createdAt, filters.to));
  }

  const rows = await db
    .select({
      parseStatus: ingestionEvents.parseStatus,
      metadata: ingestionEvents.metadata,
    })
    .from(ingestionEvents)
    .where(and(...predicates));

  let parsed = 0;
  let ambiguous = 0;
  let failed = 0;
  let reviewed = 0;
  let accepted = 0;
  let edited = 0;
  let rejected = 0;

  for (const row of rows) {
    if (row.parseStatus === 'parsed') parsed += 1;
    else if (row.parseStatus === 'failed') failed += 1;
    else ambiguous += 1;

    if (row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)) {
      const action = (row.metadata as { reviewLastAction?: unknown }).reviewLastAction;
      if (action === 'accept' || action === 'edit' || action === 'reject') {
        reviewed += 1;
        if (action === 'accept') accepted += 1;
        if (action === 'edit') edited += 1;
        if (action === 'reject') rejected += 1;
      }
    }
  }

  const total = rows.length;
  const parseFailureRatePct = total > 0 ? Math.round((failed / total) * 1000) / 10 : 0;
  const reviewCoveragePct = total > 0 ? Math.round((reviewed / total) * 1000) / 10 : 0;

  return {
    total,
    parsed,
    ambiguous,
    failed,
    reviewed,
    accepted,
    edited,
    rejected,
    parseFailureRatePct,
    reviewCoveragePct,
  };
}
