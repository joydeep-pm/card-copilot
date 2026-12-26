import {
  buildParserAdaptationCandidatesFromEvents,
  type ParserAdaptationCandidate,
  type ParserAdaptationSignalEvent,
} from '@/remote/parsers/parserAdaptationSignals';

export interface ParserPipelineQualityIssue {
  key: 'high_failure_rate' | 'high_ambiguity_rate' | 'low_review_coverage' | 'high_rejection_rate';
  severity: 'warning' | 'error';
  message: string;
}

export interface ParserPipelineQualityReport {
  totalEvents: number;
  sources: Record<string, { total: number; parsed: number; ambiguous: number; failed: number }>;
  statuses: { parsed: number; ambiguous: number; failed: number };
  review: {
    reviewedEvents: number;
    reviewCoveragePct: number;
    accepted: number;
    edited: number;
    rejected: number;
    rejectionRatePct: number;
  };
  errorFingerprints: { fingerprint: string; count: number }[];
  topAdaptationCandidates: Pick<
    ParserAdaptationCandidate,
    'key' | 'merchantLabel' | 'source' | 'eventKind' | 'suggestedWorkflowAction' | 'score'
  >[];
  metrics: {
    parseSuccessPct: number;
    ambiguityRatePct: number;
    failureRatePct: number;
  };
  issues: ParserPipelineQualityIssue[];
  status: 'pass' | 'warn' | 'fail';
}

function safeObj(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function reviewActions(metadata: unknown): ('accept' | 'edit' | 'reject')[] {
  const meta = safeObj(metadata);
  if (!meta) return [];
  const history = Array.isArray(meta.reviewHistory) ? meta.reviewHistory : [];
  const fromHistory = history
    .map((entry) => safeObj(entry)?.action)
    .filter((action): action is 'accept' | 'edit' | 'reject' => action === 'accept' || action === 'edit' || action === 'reject');
  if (fromHistory.length > 0) return [...new Set(fromHistory)];
  const last = meta.reviewLastAction;
  return last === 'accept' || last === 'edit' || last === 'reject' ? [last] : [];
}

function errorFingerprint(event: ParserAdaptationSignalEvent): string | null {
  const errorText =
    (event.parseError && event.parseError.trim()) ||
    (event.parseNotes && event.parseNotes.trim()) ||
    '';
  if (!errorText) return null;
  return errorText.toLowerCase().slice(0, 120);
}

function pct(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Number(((numerator / denominator) * 100).toFixed(1));
}

export function buildParserPipelineQualityReport(
  events: ParserAdaptationSignalEvent[],
  options?: { topErrorLimit?: number; topCandidateLimit?: number }
): ParserPipelineQualityReport {
  const topErrorLimit = Math.max(1, Math.min(options?.topErrorLimit ?? 5, 20));
  const topCandidateLimit = Math.max(1, Math.min(options?.topCandidateLimit ?? 5, 20));
  const sources: ParserPipelineQualityReport['sources'] = {};
  const statuses = { parsed: 0, ambiguous: 0, failed: 0 };
  const errorCounts = new Map<string, number>();
  let reviewedEvents = 0;
  let accepted = 0;
  let edited = 0;
  let rejected = 0;

  for (const event of events) {
    const source = (event.source || 'unknown').trim().toLowerCase() || 'unknown';
    const parseStatus = event.parseStatus === 'parsed' || event.parseStatus === 'failed' ? event.parseStatus : 'ambiguous';

    if (!sources[source]) {
      sources[source] = { total: 0, parsed: 0, ambiguous: 0, failed: 0 };
    }
    sources[source].total += 1;
    sources[source][parseStatus] += 1;
    statuses[parseStatus] += 1;

    if (parseStatus !== 'parsed') {
      const fingerprint = errorFingerprint(event);
      if (fingerprint) {
        errorCounts.set(fingerprint, (errorCounts.get(fingerprint) ?? 0) + 1);
      }
    }

    const actions = reviewActions(event.metadata);
    if (actions.length > 0) {
      reviewedEvents += 1;
      if (actions.includes('accept')) accepted += 1;
      if (actions.includes('edit')) edited += 1;
      if (actions.includes('reject')) rejected += 1;
    }
  }

  const totalEvents = events.length;
  const metrics = {
    parseSuccessPct: pct(statuses.parsed, totalEvents),
    ambiguityRatePct: pct(statuses.ambiguous, totalEvents),
    failureRatePct: pct(statuses.failed, totalEvents),
  };
  const reviewCoveragePct = pct(reviewedEvents, totalEvents);
  const rejectionRatePct = pct(rejected, Math.max(1, reviewedEvents));
  const issues: ParserPipelineQualityIssue[] = [];

  if (metrics.failureRatePct >= 15) {
    issues.push({
      key: 'high_failure_rate',
      severity: metrics.failureRatePct >= 25 ? 'error' : 'warning',
      message: `Parser failure rate is elevated (${metrics.failureRatePct}%).`,
    });
  }
  if (metrics.ambiguityRatePct >= 20) {
    issues.push({
      key: 'high_ambiguity_rate',
      severity: 'warning',
      message: `Parser ambiguity rate is elevated (${metrics.ambiguityRatePct}%).`,
    });
  }
  if (totalEvents >= 10 && reviewCoveragePct < 30) {
    issues.push({
      key: 'low_review_coverage',
      severity: 'warning',
      message: `Parser review coverage is low (${reviewCoveragePct}% of events reviewed).`,
    });
  }
  if (reviewedEvents >= 5 && rejectionRatePct >= 25) {
    issues.push({
      key: 'high_rejection_rate',
      severity: rejectionRatePct >= 40 ? 'error' : 'warning',
      message: `Parser review rejection rate is high (${rejectionRatePct}%).`,
    });
  }

  const errorFingerprints = [...errorCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, topErrorLimit)
    .map(([fingerprint, count]) => ({ fingerprint, count }));

  const topAdaptationCandidates = buildParserAdaptationCandidatesFromEvents(events)
    .slice(0, topCandidateLimit)
    .map((candidate) => ({
      key: candidate.key,
      merchantLabel: candidate.merchantLabel,
      source: candidate.source,
      eventKind: candidate.eventKind,
      suggestedWorkflowAction: candidate.suggestedWorkflowAction,
      score: candidate.score,
    }));

  const status: ParserPipelineQualityReport['status'] =
    issues.some((issue) => issue.severity === 'error')
      ? 'fail'
      : issues.length > 0
        ? 'warn'
        : 'pass';

  return {
    totalEvents,
    sources,
    statuses,
    review: {
      reviewedEvents,
      reviewCoveragePct,
      accepted,
      edited,
      rejected,
      rejectionRatePct,
    },
    errorFingerprints,
    topAdaptationCandidates,
    metrics,
    issues,
    status,
  };
}
