import {
  buildAnalyticsCoverageReport,
  getRecentAnalyticsEvents,
  summarizeRecentAnalyticsEvents,
  type AnalyticsEvent,
  type AnalyticsCoverageReport,
} from '@/analytics/events';

export interface RuntimeErrorDigestItem {
  fingerprint: string;
  count: number;
  latestAt: number;
  category: string;
  severity: string;
  contexts: string[];
}

export interface ObservabilityDigest {
  generatedAt: number;
  analyticsSummary: {
    total: number;
    byName: Record<string, number>;
    latest: number | null;
  };
  coverage: AnalyticsCoverageReport;
  runtimeErrors: {
    total: number;
    bySeverity: Record<string, number>;
    byCategory: Record<string, number>;
    topFingerprints: RuntimeErrorDigestItem[];
  };
  dataFreshness: {
    latestEventAt: number | null;
    staleMinutes: number | null;
  };
}

function buildRuntimeErrorDigest(events: AnalyticsEvent[], topLimit: number): ObservabilityDigest['runtimeErrors'] {
  const bySeverity: Record<string, number> = {};
  const byCategory: Record<string, number> = {};
  const byFingerprint = new Map<string, RuntimeErrorDigestItem>();
  let total = 0;

  for (const event of events) {
    if (event.name !== 'runtime_error') continue;
    total += 1;
    const severity = String(event.payload.errorSeverity ?? 'unknown');
    const category = String(event.payload.errorCategory ?? 'unknown');
    const fingerprint = String(event.payload.errorFingerprint ?? 'unknown');
    const context = String(event.payload.context ?? 'unknown');

    bySeverity[severity] = (bySeverity[severity] ?? 0) + 1;
    byCategory[category] = (byCategory[category] ?? 0) + 1;

    const existing = byFingerprint.get(fingerprint);
    if (existing) {
      existing.count += 1;
      existing.latestAt = Math.max(existing.latestAt, event.timestamp);
      if (!existing.contexts.includes(context) && existing.contexts.length < 5) {
        existing.contexts.push(context);
      }
      continue;
    }

    byFingerprint.set(fingerprint, {
      fingerprint,
      count: 1,
      latestAt: event.timestamp,
      category,
      severity,
      contexts: [context],
    });
  }

  const topFingerprints = [...byFingerprint.values()]
    .sort((a, b) => b.count - a.count || b.latestAt - a.latestAt)
    .slice(0, topLimit);

  return { total, bySeverity, byCategory, topFingerprints };
}

export function buildObservabilityDigestFromEvents(
  events: AnalyticsEvent[],
  options?: { now?: Date; topRuntimeErrorLimit?: number }
): ObservabilityDigest {
  const topRuntimeErrorLimit = Math.max(1, Math.min(options?.topRuntimeErrorLimit ?? 5, 20));
  const nowMs = (options?.now ?? new Date()).getTime();
  const latestEventAt = events.reduce<number | null>(
    (latest, event) => (latest == null ? event.timestamp : Math.max(latest, event.timestamp)),
    null
  );

  // Recompute coverage locally from the supplied events to keep tests deterministic.
  const domainCounts: Record<string, number> = {
    consent: 0,
    ingestion: 0,
    recommendation: 0,
    milestones: 0,
    post_transaction: 0,
    runtime: 0,
  };
  for (const event of events) {
    const name = event.name;
    if (name.startsWith('consent_') || name.startsWith('sms_') || name.startsWith('oauth_') || name.startsWith('gmail_filter_')) domainCounts.consent += 1;
    if (name.startsWith('ingestion_')) domainCounts.ingestion += 1;
    if (name.startsWith('recommendation_')) domainCounts.recommendation += 1;
    if (name.startsWith('milestone_') || name.startsWith('strategy_')) domainCounts.milestones += 1;
    if (name.startsWith('post_transaction_')) domainCounts.post_transaction += 1;
    if (name === 'runtime_error') domainCounts.runtime += 1;
  }
  const coveredDomains = Object.entries(domainCounts).filter(([, c]) => c > 0).map(([k]) => k);
  const missingDomains = Object.entries(domainCounts).filter(([, c]) => c === 0).map(([k]) => k);

  return {
    generatedAt: nowMs,
    analyticsSummary: {
      total: events.length,
      byName: events.reduce<Record<string, number>>((acc, event) => {
        acc[event.name] = (acc[event.name] ?? 0) + 1;
        return acc;
      }, {}),
      latest: latestEventAt ?? null,
    },
    coverage: {
      totalEvents: events.length,
      coveredDomains,
      missingDomains,
      domainCounts,
    },
    runtimeErrors: buildRuntimeErrorDigest(events, topRuntimeErrorLimit),
    dataFreshness: {
      latestEventAt,
      staleMinutes: latestEventAt == null ? null : Math.max(0, Math.round((nowMs - latestEventAt) / 60000)),
    },
  };
}

export function buildObservabilityDigest(
  options?: { limit?: number; now?: Date; topRuntimeErrorLimit?: number }
): ObservabilityDigest {
  const limit = Math.max(1, Math.min(options?.limit ?? 200, 500));
  const events = getRecentAnalyticsEvents(limit);
  // Preserve existing shared report implementations for live runtime usage.
  const analyticsSummary = summarizeRecentAnalyticsEvents(limit);
  const coverage = buildAnalyticsCoverageReport(limit);
  const runtimeErrors = buildRuntimeErrorDigest(events, Math.max(1, Math.min(options?.topRuntimeErrorLimit ?? 5, 20)));
  const nowMs = (options?.now ?? new Date()).getTime();
  const latestEventAt = analyticsSummary.latest;

  return {
    generatedAt: nowMs,
    analyticsSummary,
    coverage,
    runtimeErrors,
    dataFreshness: {
      latestEventAt,
      staleMinutes: latestEventAt == null ? null : Math.max(0, Math.round((nowMs - latestEventAt) / 60000)),
    },
  };
}
