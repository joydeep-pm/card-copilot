import type { ParserPipelineQualityReport } from '@/remote/parsers/parserPipelineQuality';

export interface ParserPipelineQualitySnapshot {
  timestamp: number;
  report: ParserPipelineQualityReport;
}

export interface ParserPipelineQualityTrendIssue {
  key: 'failure_rate_regression' | 'ambiguity_rate_regression' | 'review_coverage_drop' | 'rejection_rate_spike';
  severity: 'warning' | 'error';
  message: string;
}

export interface ParserPipelineQualityTrendReport {
  snapshots: number;
  latestTimestamp: number | null;
  baselineTimestamp: number | null;
  latestStatus: ParserPipelineQualityReport['status'] | 'unknown';
  baselineStatus: ParserPipelineQualityReport['status'] | 'unknown';
  deltas: {
    parseSuccessPct: number;
    failureRatePct: number;
    ambiguityRatePct: number;
    reviewCoveragePct: number;
    rejectionRatePct: number;
  } | null;
  statusCounts: Record<'pass' | 'warn' | 'fail', number>;
  issues: ParserPipelineQualityTrendIssue[];
  status: 'pass' | 'warn' | 'fail';
}

function round1(value: number): number {
  return Number(value.toFixed(1));
}

export function buildParserPipelineQualityTrendReport(
  snapshots: ParserPipelineQualitySnapshot[],
  options?: {
    minSnapshots?: number;
    failureRateRegressionWarn?: number;
    failureRateRegressionError?: number;
    ambiguityRateRegressionWarn?: number;
    reviewCoverageDropWarn?: number;
    reviewCoverageDropError?: number;
    rejectionRateSpikeWarn?: number;
    rejectionRateSpikeError?: number;
  }
): ParserPipelineQualityTrendReport {
  const minSnapshots = Math.max(2, options?.minSnapshots ?? 2);
  const sorted = [...snapshots]
    .filter((x) => Number.isFinite(x.timestamp) && x.report)
    .sort((a, b) => a.timestamp - b.timestamp);

  const statusCounts: ParserPipelineQualityTrendReport['statusCounts'] = { pass: 0, warn: 0, fail: 0 };
  for (const snapshot of sorted) {
    statusCounts[snapshot.report.status] += 1;
  }

  if (sorted.length < minSnapshots) {
    return {
      snapshots: sorted.length,
      latestTimestamp: sorted.at(-1)?.timestamp ?? null,
      baselineTimestamp: sorted[0]?.timestamp ?? null,
      latestStatus: sorted.at(-1)?.report.status ?? 'unknown',
      baselineStatus: sorted[0]?.report.status ?? 'unknown',
      deltas: null,
      statusCounts,
      issues: [],
      status: sorted.some((x) => x.report.status === 'fail') ? 'fail' : sorted.some((x) => x.report.status === 'warn') ? 'warn' : 'pass',
    };
  }

  const baseline = sorted[0].report;
  const latest = sorted.at(-1)!.report;
  const deltas = {
    parseSuccessPct: round1(latest.metrics.parseSuccessPct - baseline.metrics.parseSuccessPct),
    failureRatePct: round1(latest.metrics.failureRatePct - baseline.metrics.failureRatePct),
    ambiguityRatePct: round1(latest.metrics.ambiguityRatePct - baseline.metrics.ambiguityRatePct),
    reviewCoveragePct: round1(latest.review.reviewCoveragePct - baseline.review.reviewCoveragePct),
    rejectionRatePct: round1(latest.review.rejectionRatePct - baseline.review.rejectionRatePct),
  };

  const issues: ParserPipelineQualityTrendIssue[] = [];
  const failureWarn = options?.failureRateRegressionWarn ?? 5;
  const failureError = options?.failureRateRegressionError ?? 10;
  if (deltas.failureRatePct >= failureWarn) {
    issues.push({
      key: 'failure_rate_regression',
      severity: deltas.failureRatePct >= failureError ? 'error' : 'warning',
      message: `Parser failure rate regressed by ${deltas.failureRatePct} points.`,
    });
  }

  const ambiguityWarn = options?.ambiguityRateRegressionWarn ?? 8;
  if (deltas.ambiguityRatePct >= ambiguityWarn) {
    issues.push({
      key: 'ambiguity_rate_regression',
      severity: 'warning',
      message: `Parser ambiguity rate increased by ${deltas.ambiguityRatePct} points.`,
    });
  }

  const reviewDropWarn = options?.reviewCoverageDropWarn ?? 10;
  const reviewDropError = options?.reviewCoverageDropError ?? 20;
  if (deltas.reviewCoveragePct <= -reviewDropWarn) {
    const drop = Math.abs(deltas.reviewCoveragePct);
    issues.push({
      key: 'review_coverage_drop',
      severity: drop >= reviewDropError ? 'error' : 'warning',
      message: `Parser review coverage dropped by ${drop.toFixed(1)} points.`,
    });
  }

  const rejectionSpikeWarn = options?.rejectionRateSpikeWarn ?? 10;
  const rejectionSpikeError = options?.rejectionRateSpikeError ?? 20;
  if (deltas.rejectionRatePct >= rejectionSpikeWarn) {
    issues.push({
      key: 'rejection_rate_spike',
      severity: deltas.rejectionRatePct >= rejectionSpikeError ? 'error' : 'warning',
      message: `Parser rejection rate increased by ${deltas.rejectionRatePct} points.`,
    });
  }

  const status: ParserPipelineQualityTrendReport['status'] =
    issues.some((x) => x.severity === 'error') || latest.status === 'fail'
      ? 'fail'
      : issues.length > 0 || latest.status === 'warn'
        ? 'warn'
        : 'pass';

  return {
    snapshots: sorted.length,
    latestTimestamp: sorted.at(-1)?.timestamp ?? null,
    baselineTimestamp: sorted[0]?.timestamp ?? null,
    latestStatus: latest.status,
    baselineStatus: baseline.status,
    deltas,
    statusCounts,
    issues,
    status,
  };
}
