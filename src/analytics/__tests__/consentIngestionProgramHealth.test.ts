import { buildConsentIngestionProgramHealthReport } from '@/analytics/consentIngestionProgramHealth';

describe('buildConsentIngestionProgramHealthReport', () => {
  it('warns when sms ingestion and data-controls have warnings', () => {
    const report = buildConsentIngestionProgramHealthReport({
      gmailConsentConnectivity: { status: 'pass', checks: {} as any, issues: [], recommendedActions: [], generatedAt: '' },
      dataControls: { status: 'warn', checks: {} as any, issues: [{ source: 'retention_execution', severity: 'warning', message: 'deferred batches' }], recommendedActions: [], generatedAt: '' },
      gmailSyncOps: { status: 'pass', decision: 'run_normally', checks: {} as any, issues: [], recommendedActions: [], generatedAt: '' },
      smsIngestion: { status: 'warn', decision: 'run_limited', mode: 'verified', connectorConnected: true, permissionIssue: false, latestRun: null, issues: ['verified mode awaiting review'], recommendedActions: [], generatedAt: '' } as any,
      promoLifecycle: { status: 'pass', decision: 'run', checks: {} as any, issues: [], recommendedActions: [], generatedAt: '' } as any,
    });
    expect(report.status).toBe('warn');
    expect(report.decision).toBe('rollout_limited');
  });

  it('holds when a blocking error is present', () => {
    const report = buildConsentIngestionProgramHealthReport({
      gmailSyncOps: { status: 'fail', decision: 'pause_and_fix', checks: {} as any, issues: [{ source: 'health_trend', severity: 'error', message: 'provider disconnect' }], recommendedActions: [], generatedAt: '' },
    });
    expect(report.status).toBe('fail');
    expect(report.decision).toBe('hold');
  });
});
