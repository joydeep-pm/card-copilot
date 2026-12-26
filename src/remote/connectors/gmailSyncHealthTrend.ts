import type { GmailSyncHealthSummary } from '@/remote/connectors/gmailSyncHealth';

export interface GmailSyncHealthSnapshot {
  timestamp: number;
  summary: GmailSyncHealthSummary;
}

export interface GmailSyncHealthTrendIssue {
  key: 'severity_regression' | 'sync_lag_regression' | 'cursor_drift_regression' | 'repeated_error';
  severity: 'warning' | 'error';
  message: string;
}

export interface GmailSyncHealthTrendReport {
  snapshots: number;
  latestTimestamp: number | null;
  baselineTimestamp: number | null;
  latestState: GmailSyncHealthSummary['state'] | 'unknown';
  baselineState: GmailSyncHealthSummary['state'] | 'unknown';
  severityCounts: Record<'info' | 'warning' | 'error', number>;
  deltas: {
    syncLagMinutes: number | null;
    cursorLagMinutes: number | null;
  };
  repeatedErrors: string[];
  issues: GmailSyncHealthTrendIssue[];
  status: 'pass' | 'warn' | 'fail';
}

const severityRank: Record<GmailSyncHealthSummary['severity'], number> = { info: 1, warning: 2, error: 3 };

export function buildGmailSyncHealthTrendReport(
  snapshots: GmailSyncHealthSnapshot[],
  options?: { syncLagRegressionWarn?: number; syncLagRegressionError?: number; cursorLagRegressionWarn?: number }
): GmailSyncHealthTrendReport {
  const sorted = [...snapshots].sort((a, b) => a.timestamp - b.timestamp);
  const severityCounts = { info: 0, warning: 0, error: 0 };
  const issues: GmailSyncHealthTrendIssue[] = [];

  for (const snapshot of sorted) severityCounts[snapshot.summary.severity] += 1;

  if (sorted.length === 0) {
    return {
      snapshots: 0,
      latestTimestamp: null,
      baselineTimestamp: null,
      latestState: 'unknown',
      baselineState: 'unknown',
      severityCounts,
      deltas: { syncLagMinutes: null, cursorLagMinutes: null },
      repeatedErrors: [],
      issues,
      status: 'pass',
    };
  }

  const baseline = sorted[0].summary;
  const latest = sorted[sorted.length - 1].summary;
  const syncLagDelta =
    baseline.syncLagMinutes == null || latest.syncLagMinutes == null ? null : latest.syncLagMinutes - baseline.syncLagMinutes;
  const cursorLagDelta =
    baseline.cursorLagMinutes == null || latest.cursorLagMinutes == null ? null : latest.cursorLagMinutes - baseline.cursorLagMinutes;

  if (severityRank[latest.severity] > severityRank[baseline.severity]) {
    issues.push({
      key: 'severity_regression',
      severity: latest.severity === 'error' ? 'error' : 'warning',
      message: `Gmail sync health severity regressed from ${baseline.severity} to ${latest.severity}.`,
    });
  }

  const syncWarn = options?.syncLagRegressionWarn ?? 60;
  const syncError = options?.syncLagRegressionError ?? 180;
  if (syncLagDelta != null && syncLagDelta >= syncWarn) {
    issues.push({
      key: 'sync_lag_regression',
      severity: syncLagDelta >= syncError ? 'error' : 'warning',
      message: `Gmail sync lag increased by ${syncLagDelta} minute(s).`,
    });
  }

  const cursorWarn = options?.cursorLagRegressionWarn ?? 180;
  if (cursorLagDelta != null && cursorLagDelta >= cursorWarn) {
    issues.push({
      key: 'cursor_drift_regression',
      severity: 'warning',
      message: `Gmail cursor lag increased by ${cursorLagDelta} minute(s).`,
    });
  }

  const repeatedErrors = [...new Set(sorted.map((s) => s.summary.lastError).filter((x): x is string => !!x))];
  if (repeatedErrors.length > 0 && sorted.filter((s) => s.summary.lastError).length >= 2) {
    issues.push({
      key: 'repeated_error',
      severity: latest.severity === 'error' ? 'error' : 'warning',
      message: 'Gmail sync errors recur across multiple snapshots.',
    });
  }

  const status: GmailSyncHealthTrendReport['status'] =
    issues.some((x) => x.severity === 'error') ? 'fail' : issues.length > 0 ? 'warn' : 'pass';

  return {
    snapshots: sorted.length,
    latestTimestamp: sorted[sorted.length - 1].timestamp,
    baselineTimestamp: sorted[0].timestamp,
    latestState: latest.state,
    baselineState: baseline.state,
    severityCounts,
    deltas: { syncLagMinutes: syncLagDelta, cursorLagMinutes: cursorLagDelta },
    repeatedErrors,
    issues,
    status,
  };
}
