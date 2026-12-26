import { listIngestionEvents, type ListIngestionEventsFilters } from '@/db/operations/ingestionEvents';
import { normalizeMerchantKey } from '@/recommendation/merchantKey';

export interface ActiveMerchantPromoOffer {
  merchantKey: string;
  source: string;
  confidence: number;
  reasons: string[];
  expiresAt: string;
  expiresInDays: number;
  bonusRate: number;
  eventTimestamp: string | null;
}

export interface ActiveMerchantPromoOfferFilters {
  source?: string;
  now?: Date;
  limit?: number;
  minConfidence?: number;
  maxBonusRate?: number;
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

function getPromoRecord(row: { metadata: unknown; parsedPayload: unknown }): Record<string, unknown> | null {
  const fromMetadata =
    row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
      ? (row.metadata as Record<string, unknown>)
      : null;
  const fromPayload =
    row.parsedPayload && typeof row.parsedPayload === 'object' && !Array.isArray(row.parsedPayload)
      ? (row.parsedPayload as Record<string, unknown>)
      : null;

  const promoFromMetadata =
    fromMetadata && fromMetadata.promoOffer && typeof fromMetadata.promoOffer === 'object' && !Array.isArray(fromMetadata.promoOffer)
      ? (fromMetadata.promoOffer as Record<string, unknown>)
      : null;
  if (promoFromMetadata) return promoFromMetadata;

  const promoFromPayload =
    fromPayload && fromPayload.promoOffer && typeof fromPayload.promoOffer === 'object' && !Array.isArray(fromPayload.promoOffer)
      ? (fromPayload.promoOffer as Record<string, unknown>)
      : null;
  return promoFromPayload;
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function toFutureExpiryIso(expiresAt: unknown, now: Date): { iso: string; expiresInDays: number } | null {
  if (typeof expiresAt !== 'string') return null;
  const parsed = new Date(expiresAt);
  if (Number.isNaN(parsed.getTime())) return null;
  const diffMs = parsed.getTime() - now.getTime();
  if (diffMs <= 0) return null;
  const expiresInDays = Math.max(0, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
  return { iso: parsed.toISOString(), expiresInDays };
}

export async function getActivePromoOfferForMerchant(
  userId: number,
  merchantKey: string,
  filters: ActiveMerchantPromoOfferFilters = {}
): Promise<ActiveMerchantPromoOffer | null> {
  const normalizedMerchantKey = normalizeMerchantKey(merchantKey);
  if (!normalizedMerchantKey) return null;

  const now = filters.now ?? new Date();
  const minConfidence = Math.max(0, Math.min(filters.minConfidence ?? 0.35, 1));
  const maxBonusRate = Math.max(0.01, Math.min(filters.maxBonusRate ?? 0.5, 1));
  const rows = await listIngestionEvents(userId, {
    source: filters.source,
    statuses: ['parsed'],
    limit: Math.max(1, Math.min(filters.limit ?? 400, 1500)),
  } satisfies ListIngestionEventsFilters);

  let best: ActiveMerchantPromoOffer | null = null;

  for (const row of rows) {
    if (inferEventKind(row) !== 'promo') continue;
    if (!row.merchantKey || normalizeMerchantKey(row.merchantKey) !== normalizedMerchantKey) continue;

    const promo = getPromoRecord(row);
    if (!promo) continue;

    const hasPromoSignals = promo.hasPromoSignals === true;
    if (!hasPromoSignals) continue;

    const confidence = toFiniteNumber(promo.confidence);
    if (confidence === null || confidence < minConfidence) continue;

    const bonusRateRaw = toFiniteNumber(promo.bonusRate);
    if (bonusRateRaw === null || bonusRateRaw <= 0) continue;
    const bonusRate = Math.min(maxBonusRate, Math.max(0, Math.round(bonusRateRaw * 1000) / 1000));
    if (bonusRate <= 0) continue;

    const expiry = toFutureExpiryIso(promo.expiresAt, now);
    if (!expiry) continue;

    const reasons = Array.isArray(promo.reasons)
      ? promo.reasons.filter((reason): reason is string => typeof reason === 'string').slice(0, 8)
      : [];

    const candidate: ActiveMerchantPromoOffer = {
      merchantKey: normalizedMerchantKey,
      source: row.source,
      confidence: Math.round(confidence * 100) / 100,
      reasons,
      expiresAt: expiry.iso,
      expiresInDays: expiry.expiresInDays,
      bonusRate,
      eventTimestamp: row.eventTimestamp ? row.eventTimestamp.toISOString() : null,
    };

    if (!best) {
      best = candidate;
      continue;
    }
    if (candidate.bonusRate > best.bonusRate) {
      best = candidate;
      continue;
    }
    if (candidate.bonusRate === best.bonusRate && candidate.confidence > best.confidence) {
      best = candidate;
      continue;
    }
    if (
      candidate.bonusRate === best.bonusRate &&
      candidate.confidence === best.confidence &&
      candidate.expiresInDays < best.expiresInDays
    ) {
      best = candidate;
    }
  }

  return best;
}
