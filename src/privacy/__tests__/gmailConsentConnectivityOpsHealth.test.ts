import { buildGmailConsentConnectivityOpsHealthReport } from '@/privacy/gmailConsentConnectivityOpsHealth';
import type { ConsentCenterStatus } from '@/privacy/consentCenterStatus';
import type { GmailSyncHealthSummary } from '@/remote/connectors/gmailSyncHealth';
import type { GmailSyncOpsReleaseGateReport } from '@/remote/connectors/gmailSyncOpsReleaseGate';

function consentStatus(partial?: Partial<ConsentCenterStatus>): ConsentCenterStatus {
  return {
    gmailDataAccess: {
      status: 'enabled',
      purposeBound: true,
      revocable: true,
      effective: true,
      reason: null,
    },
    smsIngestion: {
      status: 'disabled',
      purposeBound: true,
      revocable: true,
      effective: false,
      reason: 'mode_manual',
      mode: 'manual',
      permissionState: 'required',
    },
    ...partial,
  };
}

function gmailHealth(partial?: Partial<GmailSyncHealthSummary>): GmailSyncHealthSummary {
  return {
    provider: 'gmail',
    state: 'healthy',
    severity: 'info',
    filterPolicy: 'txns',
    syncLagMinutes: 10,
    cursorLagMinutes: 10,
    cursorAheadMinutes: null,
    lastError: null,
    incrementalMode: null,
    issues: [],
    suggestedActions: [],
    runSummary: null,
    ...partial,
  };
}

function gate(partial?: Partial<GmailSyncOpsReleaseGateReport>): GmailSyncOpsReleaseGateReport {
  return {
    generatedAt: new Date().toISOString(),
    status: 'pass',
    decision: 'run_normally',
    checks: { healthTrend: 'pass', runPlanTrend: 'pass', incrementalMode: 'pass' },
    issues: [],
    recommendedActions: [],
    ...partial,
  };
}

describe('privacy/gmailConsentConnectivityOpsHealth', () => {
  it('passes when consent/effective health and gate are healthy', () => {
    const report = buildGmailConsentConnectivityOpsHealthReport({
      consentCenter: consentStatus(),
      gmailSyncHealth: gmailHealth(),
      gmailSyncOpsGate: gate(),
    });
    expect(report.status).toBe('pass');
    expect(report.issues).toHaveLength(0);
    expect(report.checks.incrementalMode).toBe('missing');
  });

  it('warns when gmail consent is blocked and gate is caution', () => {
    const report = buildGmailConsentConnectivityOpsHealthReport({
      consentCenter: consentStatus({ gmailDataAccess: { status: 'blocked', purposeBound: true, revocable: true, effective: false, reason: 'connector_not_connected' } }),
      gmailSyncHealth: gmailHealth({ severity: 'warning', issues: [{ key: 'connector_disconnected', severity: 'warning', message: 'Disconnected' }] }),
      gmailSyncOpsGate: gate({ status: 'warn', decision: 'run_with_caution' }),
    });
    expect(report.status).toBe('warn');
    expect(report.recommendedActions.join(' ')).toContain('Reconnect Gmail OAuth');
  });

  it('warns when incremental mode is degraded', () => {
    const report = buildGmailConsentConnectivityOpsHealthReport({
      consentCenter: consentStatus(),
      gmailSyncHealth: gmailHealth({
        incrementalMode: {
          activeMode: 'query_after',
          requestedMode: 'history_cursor',
          degraded: true,
          fallbackReason: 'history_id_missing',
        },
      }),
      gmailSyncOpsGate: gate(),
    });

    expect(report.status).toBe('warn');
    expect(report.checks.incrementalMode).toBe('warn');
    expect(report.issues.some((issue) => issue.source === 'gmail_incremental_mode')).toBe(true);
    expect(
      report.recommendedActions.some((action) =>
        action.includes('incremental mode fallback prerequisites'),
      ),
    ).toBe(true);
  });
});
