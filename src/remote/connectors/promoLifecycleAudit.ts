export interface PromoLifecycleAuditEvent {
  source?: string | null;
  eventKind?: string | null;
  parseStatus?: string | null;
  eventTimestamp?: string | Date | null;
  metadata?: Record<string, unknown> | null;
  parsedPayload?: Record<string, unknown> | null;
}

export interface PromoLifecycleAuditIssue {
  key: 'low_expiry_coverage' | 'high_expired_share' | 'low_confidence_promos';
  severity: 'warning' | 'error';
  message: string;
}

export interface PromoLifecycleAuditReport {
  generatedAt: string;
  totalPromoEvents: number;
  parsedPromoEvents: number;
  withPromoMetadata: number;
  expiryCoveragePct: number;
  expiredCount: number;
  expiringSoonCount: number;
  noExpiryCount: number;
  avgPromoConfidence: number;
  confidenceBuckets: {
    low: number;
    medium: number;
    high: number;
  };
  sourceCounts: Record<string, number>;
  topReasonCounts: { reason: string; count: number }[];
  issues: PromoLifecycleAuditIssue[];
  status: 'pass' | 'warn' | 'fail';
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function normalizeSource(value?: string | null): string {
  const raw = (value ?? '').trim().toLowerCase();
  return raw || 'unknown';
}

function normalizePromoMetadata(event: PromoLifecycleAuditEvent): Record<string, unknown> | null {
  const fromMetadata = event.metadata && typeof event.metadata === 'object' ? (event.metadata as Record<string, unknown>) : null;
  const fromPayload =
    event.parsedPayload && typeof event.parsedPayload === 'object'
      ? ((event.parsedPayload as Record<string, unknown>).promoOffer as Record<string, unknown> | undefined)
      : undefined;

  const nestedPromo =
    fromMetadata && typeof fromMetadata.promoOffer === 'object' && fromMetadata.promoOffer
      ? (fromMetadata.promoOffer as Record<string, unknown>)
      : null;

  return nestedPromo ?? fromPayload ?? null;
}

function parseDateMaybe(value: unknown): Date | null {
  if (typeof value !== 'string' && !(value instanceof Date)) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function bucketConfidence(value: number): 'low' | 'medium' | 'high' {
  if (value >= 0.8) return 'high';
  if (value >= 0.5) return 'medium';
  return 'low';
}

function countBy<T extends string>(items: T[]): Record<string, number> {
  return items.reduce<Record<string, number>>((acc, item) => {
    acc[item] = (acc[item] ?? 0) + 1;
    return acc;
  }, {});
}

export function buildPromoLifecycleAuditReport(
  events: PromoLifecycleAuditEvent[],
  options?: { now?: Date; expiringSoonDays?: number; topReasonLimit?: number }
): PromoLifecycleAuditReport {
  const now = options?.now ?? new Date();
  const expiringSoonDays = Math.max(1, Math.min(options?.expiringSoonDays ?? 7, 60));
  const topReasonLimit = Math.max(1, Math.min(options?.topReasonLimit ?? 8, 20));

  const promoEvents = events.filter((event) => String(event.eventKind ?? '').toLowerCase() === 'promo');
  const parsedPromoEvents = promoEvents.filter((event) => String(event.parseStatus ?? '').toLowerCase() === 'parsed');

  const sourceCounts = countBy(promoEvents.map((event) => normalizeSource(event.source)));
  const reasonCounts: Record<string, number> = {};
  const confidenceBuckets = { low: 0, medium: 0, high: 0 };
  const confidences: number[] = [];

  let withPromoMetadata = 0;
  let expiryCount = 0;
  let expiredCount = 0;
  let expiringSoonCount = 0;
  let noExpiryCount = 0;

  for (const event of promoEvents) {
    const promo = normalizePromoMetadata(event);
    if (!promo) {
      noExpiryCount += 1;
      continue;
    }

    withPromoMetadata += 1;

    const confidenceRaw = typeof promo.confidence === 'number' ? promo.confidence : null;
    if (confidenceRaw != null && Number.isFinite(confidenceRaw)) {
      const normalized = Math.max(0, Math.min(1, confidenceRaw));
      confidences.push(normalized);
      confidenceBuckets[bucketConfidence(normalized)] += 1;
    }

    const reasons = Array.isArray(promo.reasons) ? promo.reasons : [];
    for (const reason of reasons) {
      if (typeof reason !== 'string' || !reason.trim()) continue;
      const key = reason.trim().toLowerCase();
      reasonCounts[key] = (reasonCounts[key] ?? 0) + 1;
    }

    const expiresAt = parseDateMaybe(promo.expiresAt);
    if (!expiresAt) {
      noExpiryCount += 1;
      continue;
    }

    expiryCount += 1;
    const diffDays = (expiresAt.getTime() - now.getTime()) / (24 * 60 * 60 * 1000);
    if (diffDays < 0) {
      expiredCount += 1;
    } else if (diffDays <= expiringSoonDays) {
      expiringSoonCount += 1;
    }
  }

  const expiryCoveragePct = promoEvents.length === 0 ? 0 : round2((expiryCount / promoEvents.length) * 100);
  const avgPromoConfidence =
    confidences.length === 0 ? 0 : round2(confidences.reduce((sum, value) => sum + value, 0) / confidences.length);

  const issues: PromoLifecycleAuditIssue[] = [];
  if (promoEvents.length > 0 && expiryCoveragePct < 40) {
    issues.push({
      key: 'low_expiry_coverage',
      severity: expiryCoveragePct < 20 ? 'error' : 'warning',
      message: `Promo expiry coverage is ${expiryCoveragePct}% across promo events.`,
    });
  }
  if (promoEvents.length > 0 && expiredCount / promoEvents.length >= 0.5) {
    issues.push({
      key: 'high_expired_share',
      severity: expiredCount / promoEvents.length >= 0.75 ? 'error' : 'warning',
      message: `A high share of promo events are already expired (${expiredCount}/${promoEvents.length}).`,
    });
  }
  if (withPromoMetadata > 0 && confidenceBuckets.low / Math.max(withPromoMetadata, 1) >= 0.5) {
    issues.push({
      key: 'low_confidence_promos',
      severity: confidenceBuckets.low / Math.max(withPromoMetadata, 1) >= 0.75 ? 'error' : 'warning',
      message: `Low-confidence promo parsing dominates current sample (${confidenceBuckets.low}/${withPromoMetadata}).`,
    });
  }

  const status: PromoLifecycleAuditReport['status'] =
    issues.some((issue) => issue.severity === 'error') ? 'fail' : issues.length > 0 ? 'warn' : 'pass';

  return {
    generatedAt: now.toISOString(),
    totalPromoEvents: promoEvents.length,
    parsedPromoEvents: parsedPromoEvents.length,
    withPromoMetadata,
    expiryCoveragePct,
    expiredCount,
    expiringSoonCount,
    noExpiryCount,
    avgPromoConfidence,
    confidenceBuckets,
    sourceCounts,
    topReasonCounts: Object.entries(reasonCounts)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, topReasonLimit)
      .map(([reason, count]) => ({ reason, count })),
    issues,
    status,
  };
}
