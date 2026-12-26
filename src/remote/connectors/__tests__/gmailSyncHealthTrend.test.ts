import { buildGmailSyncHealthTrendReport } from '@/remote/connectors/gmailSyncHealthTrend';
import type { GmailSyncHealthSummary } from '@/remote/connectors/gmailSyncHealth';

function mkSummary(overrides: Partial<GmailSyncHealthSummary>): GmailSyncHealthSummary {
  return {
    provider: 'gmail',
    state: 'healthy',
    severity: 'info',
    filterPolicy: 'txns_only',
    syncLagMinutes: 5,
    cursorLagMinutes: 5,
    cursorAheadMinutes: 0,
    lastError: null,
    incrementalMode: null,
    issues: [],
    suggestedActions: [],
    runSummary: null,
    ...overrides,
  };
}

describe('gmailSyncHealthTrend', () => {
  it('flags severity and lag regressions with repeated errors', () => {
    const baseline = mkSummary({ severity: 'info', syncLagMinutes: 10, cursorLagMinutes: 20, lastError: 'timeout' });
    const latest = mkSummary({ severity: 'error', state: 'degraded', syncLagMinutes: 250, cursorLagMinutes: 260, lastError: 'timeout' });
    const report = buildGmailSyncHealthTrendReport([
      { timestamp: 1, summary: baseline },
      { timestamp: 2, summary: latest },
    ]);
    expect(report.status).toBe('fail');
    expect(report.issues.map((x) => x.key)).toEqual(expect.arrayContaining(['severity_regression', 'sync_lag_regression', 'cursor_drift_regression', 'repeated_error']));
  });

  it('returns pass for no snapshots', () => {
    expect(buildGmailSyncHealthTrendReport([]).status).toBe('pass');
  });
});
