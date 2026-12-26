import type { ExperimentTelemetryReport } from '@/experiments/reporting';

export interface ExperimentTelemetryTrendSnapshot {
  timestamp: number;
  report: ExperimentTelemetryReport;
}

export interface ExperimentTelemetryTrendIssue {
  key: 'status_regression' | 'exposure_drop' | 'new_error_issues';
  severity: 'warning' | 'error';
  message: string;
}

export interface ExperimentTelemetryTrendReport {
  experimentKey: string | null;
  snapshots: number;
  baselineTimestamp: number | null;
  latestTimestamp: number | null;
  baselineExposures: number | null;
  latestExposures: number | null;
  exposureDelta: number | null;
  baselineStatus: ExperimentTelemetryReport['status'] | null;
  latestStatus: ExperimentTelemetryReport['status'] | null;
  newErrorIssueKeys: string[];
  issues: ExperimentTelemetryTrendIssue[];
  status: 'pass' | 'warn' | 'fail';
}

function statusRank(status: ExperimentTelemetryReport['status']): number {
  if (status === 'fail') return 3;
  if (status === 'warn') return 2;
  return 1;
}

export function buildExperimentTelemetryTrendReport(
  snapshots: ExperimentTelemetryTrendSnapshot[],
  options?: { exposureDropWarnPct?: number; exposureDropErrorPct?: number }
): ExperimentTelemetryTrendReport {
  const sorted = [...snapshots].sort((a, b) => a.timestamp - b.timestamp);
  const issues: ExperimentTelemetryTrendIssue[] = [];

  if (sorted.length === 0) {
    return {
      experimentKey: null,
      snapshots: 0,
      baselineTimestamp: null,
      latestTimestamp: null,
      baselineExposures: null,
      latestExposures: null,
      exposureDelta: null,
      baselineStatus: null,
      latestStatus: null,
      newErrorIssueKeys: [],
      issues,
      status: 'pass',
    };
  }

  const baseline = sorted[0].report;
  const latest = sorted[sorted.length - 1].report;
  const experimentKey = latest.experimentKey || baseline.experimentKey || null;
  const exposureDelta = latest.totalExposures - baseline.totalExposures;

  if (statusRank(latest.status) > statusRank(baseline.status)) {
    issues.push({
      key: 'status_regression',
      severity: latest.status === 'fail' ? 'error' : 'warning',
      message: `Experiment telemetry status regressed from ${baseline.status} to ${latest.status}.`,
    });
  }

  const exposureDropWarnPct = options?.exposureDropWarnPct ?? 20;
  const exposureDropErrorPct = options?.exposureDropErrorPct ?? 50;
  if (baseline.totalExposures > 0) {
    const pctDrop = ((baseline.totalExposures - latest.totalExposures) / baseline.totalExposures) * 100;
    if (pctDrop >= exposureDropWarnPct) {
      issues.push({
        key: 'exposure_drop',
        severity: pctDrop >= exposureDropErrorPct ? 'error' : 'warning',
        message: `Experiment exposures dropped by ${Math.round(pctDrop)}% (${baseline.totalExposures} -> ${latest.totalExposures}).`,
      });
    }
  }

  const baselineIssueSeverities = new Map(baseline.issues.map((x) => [x.key, x.severity]));
  const newErrorIssueKeys = latest.issues
    .filter((x) => x.severity === 'error')
    .filter((x) => baselineIssueSeverities.get(x.key) !== 'error')
    .map((x) => x.key);

  if (newErrorIssueKeys.length > 0) {
    issues.push({
      key: 'new_error_issues',
      severity: 'error',
      message: `New error-severity telemetry issues appeared: ${newErrorIssueKeys.join(', ')}.`,
    });
  }

  const status: ExperimentTelemetryTrendReport['status'] =
    issues.some((i) => i.severity === 'error') ? 'fail' : issues.length > 0 ? 'warn' : 'pass';

  return {
    experimentKey,
    snapshots: sorted.length,
    baselineTimestamp: sorted[0].timestamp,
    latestTimestamp: sorted[sorted.length - 1].timestamp,
    baselineExposures: baseline.totalExposures,
    latestExposures: latest.totalExposures,
    exposureDelta,
    baselineStatus: baseline.status,
    latestStatus: latest.status,
    newErrorIssueKeys,
    issues,
    status,
  };
}

