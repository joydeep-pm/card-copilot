import type { AnalyticsSchemaAuditReport } from '@/analytics/eventSchemaAudit';

export interface AnalyticsSchemaAuditTrendSnapshot {
  timestamp: number;
  report: AnalyticsSchemaAuditReport;
}

export interface AnalyticsSchemaAuditTrendIssue {
  key: 'status_regression' | 'new_schema_gaps' | 'issue_volume_spike';
  severity: 'warning' | 'error';
  message: string;
}

export interface AnalyticsSchemaAuditTrendReport {
  snapshots: number;
  baselineTimestamp: number | null;
  latestTimestamp: number | null;
  issueCountDelta: number | null;
  baselineStatus: AnalyticsSchemaAuditReport['status'] | null;
  latestStatus: AnalyticsSchemaAuditReport['status'] | null;
  newIssueSignatures: string[];
  issues: AnalyticsSchemaAuditTrendIssue[];
  status: 'pass' | 'warn' | 'fail';
}

function statusRank(status: AnalyticsSchemaAuditReport['status']): number {
  return status === 'pass' ? 0 : status === 'warn' ? 1 : 2;
}

export function buildAnalyticsSchemaAuditTrendReport(
  snapshots: AnalyticsSchemaAuditTrendSnapshot[],
  options?: { issueSpikeWarn?: number; issueSpikeError?: number }
): AnalyticsSchemaAuditTrendReport {
  const sorted = [...snapshots].sort((a, b) => a.timestamp - b.timestamp);
  const issues: AnalyticsSchemaAuditTrendIssue[] = [];
  if (sorted.length === 0) {
    return {
      snapshots: 0,
      baselineTimestamp: null,
      latestTimestamp: null,
      issueCountDelta: null,
      baselineStatus: null,
      latestStatus: null,
      newIssueSignatures: [],
      issues,
      status: 'pass',
    };
  }

  const baseline = sorted[0].report;
  const latest = sorted[sorted.length - 1].report;
  const issueCountDelta = latest.issueCount - baseline.issueCount;
  const baselineSigs = new Set(baseline.issues.map((i) => `${i.eventName}:${i.missingKeys.join(',')}`));
  const newIssueSignatures = latest.issues
    .map((i) => `${i.eventName}:${i.missingKeys.join(',')}`)
    .filter((sig) => !baselineSigs.has(sig));

  if (statusRank(latest.status) > statusRank(baseline.status)) {
    issues.push({
      key: 'status_regression',
      severity: latest.status === 'fail' ? 'error' : 'warning',
      message: `Schema audit status regressed from ${baseline.status} to ${latest.status}.`,
    });
  }
  if (newIssueSignatures.length > 0) {
    issues.push({
      key: 'new_schema_gaps',
      severity: newIssueSignatures.some((sig) => sig.startsWith('runtime_error:')) ? 'error' : 'warning',
      message: `New schema gaps detected: ${newIssueSignatures.join('; ')}.`,
    });
  }
  const issueSpikeWarn = options?.issueSpikeWarn ?? 3;
  const issueSpikeError = options?.issueSpikeError ?? 8;
  if (issueCountDelta >= issueSpikeWarn) {
    issues.push({
      key: 'issue_volume_spike',
      severity: issueCountDelta >= issueSpikeError ? 'error' : 'warning',
      message: `Schema audit issue volume increased by ${issueCountDelta}.`,
    });
  }

  const status: AnalyticsSchemaAuditTrendReport['status'] =
    issues.some((i) => i.severity === 'error') ? 'fail' : issues.length > 0 ? 'warn' : 'pass';

  return {
    snapshots: sorted.length,
    baselineTimestamp: sorted[0].timestamp,
    latestTimestamp: sorted[sorted.length - 1].timestamp,
    issueCountDelta,
    baselineStatus: baseline.status,
    latestStatus: latest.status,
    newIssueSignatures,
    issues,
    status,
  };
}

