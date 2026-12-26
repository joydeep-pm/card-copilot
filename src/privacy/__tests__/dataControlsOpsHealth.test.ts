import { buildDataControlsOpsHealthReport } from '@/privacy/dataControlsOpsHealth';

describe('buildDataControlsOpsHealthReport', () => {
  it('warns for blocked consent and retention deferrals', () => {
    const report = buildDataControlsOpsHealthReport({
      consentCenter: {
        gmailDataAccess: { status: 'blocked', effective: false, reason: 'connector_not_connected' },
        smsIngestion: { status: 'enabled', mode: 'auto', permissionState: 'granted', effective: true, reason: null },
      } as any,
      exportVerification: { status: 'pass', issues: [] } as any,
      exportDeleteReconciliation: { status: 'pass', issues: [] } as any,
      retentionExecutionPlan: { warnings: ['Delete actions capped at 100 items for this run (50 deferred).'] } as any,
    });

    expect(report.status).toBe('warn');
    expect(report.issues.some((i) => i.source === 'consent_center')).toBe(true);
    expect(report.recommendedActions.some((x) => x.includes('retention execution batches'))).toBe(true);
  });

  it('fails when export verification returns errors', () => {
    const report = buildDataControlsOpsHealthReport({
      consentCenter: {
        gmailDataAccess: { status: 'disabled', effective: false, reason: 'consent_off' },
        smsIngestion: { status: 'disabled', mode: 'manual', permissionState: 'required', effective: false, reason: 'mode_manual' },
      } as any,
      exportVerification: { status: 'fail', issues: [{ severity: 'error', message: 'bad manifest' }] } as any,
      exportDeleteReconciliation: { status: 'pass', issues: [] } as any,
      retentionExecutionPlan: { warnings: [] } as any,
    });

    expect(report.status).toBe('fail');
    expect(report.recommendedActions.some((x) => x.includes('compliance export/delete rollout'))).toBe(true);
  });
});
