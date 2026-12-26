import type { AnalyticsSchemaAuditReport } from '@/analytics/eventSchemaAudit';
import { buildAnalyticsSchemaAuditTrendReport } from '@/analytics/eventSchemaAuditTrend';

function report(overrides: Partial<AnalyticsSchemaAuditReport> = {}): AnalyticsSchemaAuditReport {
  return {
    totalEvents: 20,
    checkedEvents: 10,
    issues: [],
    issueCount: 0,
    status: 'pass',
    ...overrides,
  };
}

describe('analytics/eventSchemaAuditTrend', () => {
  it('passes with stable schema audit snapshots', () => {
    const trend = buildAnalyticsSchemaAuditTrendReport([
      { timestamp: 1, report: report() },
      { timestamp: 2, report: report({ totalEvents: 25, checkedEvents: 12 }) },
    ]);

    expect(trend.status).toBe('pass');
    expect(trend.issueCountDelta).toBe(0);
    expect(trend.newIssueSignatures).toHaveLength(0);
  });

  it('flags status regression, new issues, and issue spikes', () => {
    const baseline = report({
      status: 'warn',
      issueCount: 1,
      issues: [{ eventName: 'share_intake_applied', severity: 'warning', missingKeys: ['merchantId'], count: 1 }],
    });
    const latest = report({
      status: 'fail',
      issueCount: 11,
      issues: [
        { eventName: 'share_intake_applied', severity: 'warning', missingKeys: ['merchantId'], count: 2 },
        { eventName: 'runtime_error', severity: 'error', missingKeys: ['errorSeverity'], count: 9 },
      ],
    });

    const trend = buildAnalyticsSchemaAuditTrendReport(
      [
        { timestamp: 1, report: baseline },
        { timestamp: 2, report: latest },
      ],
      { issueSpikeWarn: 3, issueSpikeError: 8 }
    );

    expect(trend.status).toBe('fail');
    expect(trend.issues.map((i) => i.key)).toEqual(
      expect.arrayContaining(['status_regression', 'new_schema_gaps', 'issue_volume_spike'])
    );
    expect(trend.newIssueSignatures).toContain('runtime_error:errorSeverity');
  });
});

