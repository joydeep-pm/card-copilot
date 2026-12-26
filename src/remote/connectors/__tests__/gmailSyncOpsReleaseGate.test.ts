import { buildGmailSyncOpsReleaseGateReport } from '@/remote/connectors/gmailSyncOpsReleaseGate';

describe('buildGmailSyncOpsReleaseGateReport', () => {
  it('returns hold when error issues exist', () => {
    const report = buildGmailSyncOpsReleaseGateReport({
      now: new Date('2026-02-24T00:00:00Z'),
      healthTrend: {
        status: 'fail',
        issues: [{ key: 'severity_regression', severity: 'error', message: 'x' }],
      } as any,
      runPlanTrend: {
        status: 'warn',
        blockedCount: 3,
        issues: [{ key: 'blocked_repeat', severity: 'warning', message: 'y' }],
      } as any,
    });

    expect(report.decision).toBe('pause_and_fix');
    expect(report.status).toBe('fail');
    expect(report.recommendedActions.some((x) => x.includes('blocked Gmail sync states'))).toBe(true);
  });

  it('warns on missing reports', () => {
    const report = buildGmailSyncOpsReleaseGateReport({});
    expect(report.status).toBe('warn');
    expect(report.checks.healthTrend).toBe('missing');
    expect(report.checks.runPlanTrend).toBe('missing');
  });
});
