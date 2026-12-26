import type { ObservabilityDigest } from '@/analytics/observabilityDigest';

export interface ObservabilityTrendSnapshot {
  timestamp: number;
  digest: ObservabilityDigest;
}

export interface ObservabilityTrendIssue {
  key: 'runtime_error_spike' | 'coverage_regression' | 'freshness_regression';
  severity: 'warning' | 'error';
  message: string;
}

export interface ObservabilityTrendReport {
  snapshots: number;
  latestTimestamp: number | null;
  baselineTimestamp: number | null;
  runtimeErrorDelta: number | null;
  latestMissingDomains: string[];
  baselineMissingDomains: string[];
  staleMinutesDelta: number | null;
  issues: ObservabilityTrendIssue[];
  status: 'pass' | 'warn' | 'fail';
}

export function buildObservabilityTrendReport(
  snapshots: ObservabilityTrendSnapshot[],
  options?: { runtimeErrorSpikeWarn?: number; runtimeErrorSpikeError?: number; freshnessRegressionWarn?: number }
): ObservabilityTrendReport {
  const sorted = [...snapshots].sort((a, b) => a.timestamp - b.timestamp);
  const issues: ObservabilityTrendIssue[] = [];
  if (sorted.length === 0) {
    return {
      snapshots: 0,
      latestTimestamp: null,
      baselineTimestamp: null,
      runtimeErrorDelta: null,
      latestMissingDomains: [],
      baselineMissingDomains: [],
      staleMinutesDelta: null,
      issues,
      status: 'pass',
    };
  }

  const baseline = sorted[0].digest;
  const latest = sorted[sorted.length - 1].digest;
  const runtimeErrorDelta = latest.runtimeErrors.total - baseline.runtimeErrors.total;
  const staleMinutesDelta =
    baseline.dataFreshness.staleMinutes == null || latest.dataFreshness.staleMinutes == null
      ? null
      : latest.dataFreshness.staleMinutes - baseline.dataFreshness.staleMinutes;

  const errWarn = options?.runtimeErrorSpikeWarn ?? 3;
  const errError = options?.runtimeErrorSpikeError ?? 10;
  if (runtimeErrorDelta >= errWarn) {
    issues.push({
      key: 'runtime_error_spike',
      severity: runtimeErrorDelta >= errError ? 'error' : 'warning',
      message: `Runtime errors increased by ${runtimeErrorDelta}.`,
    });
  }

  const baselineMissing = new Set(baseline.coverage.missingDomains);
  const latestMissing = new Set(latest.coverage.missingDomains);
  const newMissing = [...latestMissing].filter((x) => !baselineMissing.has(x));
  if (newMissing.length > 0) {
    issues.push({
      key: 'coverage_regression',
      severity: newMissing.includes('runtime') || newMissing.includes('recommendation') ? 'error' : 'warning',
      message: `Coverage regressed; new missing domains: ${newMissing.join(', ')}.`,
    });
  }

  const freshnessWarn = options?.freshnessRegressionWarn ?? 30;
  if (staleMinutesDelta != null && staleMinutesDelta >= freshnessWarn) {
    issues.push({
      key: 'freshness_regression',
      severity: staleMinutesDelta >= freshnessWarn * 3 ? 'error' : 'warning',
      message: `Observability data freshness regressed by ${staleMinutesDelta} minute(s).`,
    });
  }

  const status: ObservabilityTrendReport['status'] =
    issues.some((x) => x.severity === 'error') ? 'fail' : issues.length > 0 ? 'warn' : 'pass';

  return {
    snapshots: sorted.length,
    latestTimestamp: sorted[sorted.length - 1].timestamp,
    baselineTimestamp: sorted[0].timestamp,
    runtimeErrorDelta,
    latestMissingDomains: latest.coverage.missingDomains,
    baselineMissingDomains: baseline.coverage.missingDomains,
    staleMinutesDelta,
    issues,
    status,
  };
}
