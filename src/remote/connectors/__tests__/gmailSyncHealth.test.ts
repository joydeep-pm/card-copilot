import type { IngestionConnectorStatus, IngestionRunResult } from '@/remote/connectors/types';
import { buildGmailSyncHealthSummary } from '@/remote/connectors/gmailSyncHealth';

function status(overrides: Partial<IngestionConnectorStatus> = {}): IngestionConnectorStatus {
  return {
    provider: 'gmail',
    mode: 'oauth',
    consentGranted: true,
    connected: true,
    lastSyncAt: Date.parse('2026-02-24T11:30:00.000Z'),
    ...overrides,
  };
}

function run(overrides: Partial<IngestionRunResult> = {}): IngestionRunResult {
  return {
    created: 4,
    scanned: 12,
    duplicates: 2,
    ambiguous: 1,
    failed: 0,
    ...overrides,
  };
}

describe('remote/connectors/gmailSyncHealth', () => {
  const now = new Date('2026-02-24T12:00:00.000Z');

  it('reports healthy status for a recent synced connector', () => {
    const health = buildGmailSyncHealthSummary({
      status: status(),
      lastRun: run(),
      syncCursorSeconds: Math.floor(Date.parse('2026-02-24T11:29:00.000Z') / 1000),
      filterPolicy: 'transactions_only',
      now,
    });

    expect(health.state).toBe('healthy');
    expect(health.severity).toBe('info');
    expect(health.issues).toHaveLength(0);
    expect(health.syncLagMinutes).toBe(30);
  });

  it('reports consent required before sync diagnostics', () => {
    const health = buildGmailSyncHealthSummary({
      status: status({ consentGranted: false, connected: false, lastSyncAt: null }),
      now,
    });

    expect(health.state).toBe('consent_required');
    expect(health.severity).toBe('warning');
    expect(health.issues.map((x) => x.key)).toContain('consent_required');
    expect(health.suggestedActions[0]).toMatch(/enable Gmail data access consent/i);
  });

  it('flags stale sync and missing cursor for connected accounts', () => {
    const health = buildGmailSyncHealthSummary({
      status: status({ lastSyncAt: Date.parse('2026-02-24T04:00:00.000Z') }),
      lastRun: run({ failed: 2 }),
      lastError: 'gmail_api_error_429',
      syncCursorSeconds: null,
      now,
      expectedSyncIntervalMinutes: 30,
    });

    expect(health.state).toBe('degraded');
    expect(health.severity).toBe('warning');
    expect(health.issues.map((x) => x.key)).toEqual(
      expect.arrayContaining(['stale_sync', 'cursor_missing', 'last_error_present', 'sync_run_failed'])
    );
  });

  it('flags future cursors as an error', () => {
    const health = buildGmailSyncHealthSummary({
      status: status(),
      syncCursorSeconds: Math.floor(Date.parse('2026-02-24T12:05:00.000Z') / 1000),
      now,
    });

    expect(health.state).toBe('degraded');
    expect(health.severity).toBe('error');
    expect(health.issues.map((x) => x.key)).toContain('cursor_in_future');
  });
});

