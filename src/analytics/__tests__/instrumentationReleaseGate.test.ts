import type { AnalyticsCoverageReport } from '@/analytics/events';
import type { AnalyticsSchemaAuditTrendReport } from '@/analytics/eventSchemaAuditTrend';
import { buildInstrumentationReleaseGateReport } from '@/analytics/instrumentationReleaseGate';

function coverage(overrides: Partial<AnalyticsCoverageReport> = {}): AnalyticsCoverageReport {
  return {
    totalEvents: 100,
    coveredDomains: ['consent', 'ingestion', 'recommendation', 'milestones', 'post_transaction', 'runtime'],
    missingDomains: [],
    domainCounts: {},
    ...overrides,
  };
}

function schemaTrend(overrides: Partial<AnalyticsSchemaAuditTrendReport> = {}): AnalyticsSchemaAuditTrendReport {
  return {
    snapshots: 2,
    baselineTimestamp: 1,
    latestTimestamp: 2,
    issueCountDelta: 0,
    baselineStatus: 'pass',
    latestStatus: 'pass',
    newIssueSignatures: [],
    issues: [],
    status: 'pass',
    ...overrides,
  };
}

describe('analytics/instrumentationReleaseGate', () => {
  it('ships when coverage and schema trend are healthy', () => {
    const gate = buildInstrumentationReleaseGateReport({
      coverage: coverage(),
      schemaAuditTrend: schemaTrend(),
      now: new Date('2026-02-24T12:00:00.000Z'),
    });

    expect(gate.decision).toBe('ship');
    expect(gate.status).toBe('pass');
  });

  it('holds when critical coverage domains are missing or schema trend fails', () => {
    const gate = buildInstrumentationReleaseGateReport({
      coverage: coverage({ missingDomains: ['runtime', 'recommendation'] }),
      schemaAuditTrend: schemaTrend({
        status: 'fail',
        issues: [{ key: 'status_regression', severity: 'error', message: 'regressed' }],
      }),
    });

    expect(gate.decision).toBe('hold');
    expect(gate.status).toBe('fail');
    expect(gate.issues.some((i) => i.source === 'coverage' && i.severity === 'error')).toBe(true);
  });

  it('ships with caution when reports are missing', () => {
    const gate = buildInstrumentationReleaseGateReport({});
    expect(gate.decision).toBe('ship_with_caution');
    expect(gate.checks.map((c) => c.status)).toEqual(expect.arrayContaining(['missing']));
  });
});

