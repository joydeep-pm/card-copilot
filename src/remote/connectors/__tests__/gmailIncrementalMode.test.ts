import {
  resolveGmailIncrementalMode,
  toIncrementalHealthMeta,
  type GmailIncrementalCapabilities,
  type GmailIncrementalModeResult,
} from '@/remote/connectors/gmailIncrementalMode';
import { buildGmailSyncHealthSummary } from '@/remote/connectors/gmailSyncHealth';
import { buildGmailSyncOpsReleaseGateReport } from '@/remote/connectors/gmailSyncOpsReleaseGate';
import type { IngestionConnectorStatus } from '@/remote/connectors/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function caps(overrides: Partial<GmailIncrementalCapabilities> = {}): GmailIncrementalCapabilities {
  return {
    hasHistoryId: true,
    historyIdExpired: false,
    watchConfigured: true,
    oauthScopeCoversHistory: true,
    ...overrides,
  };
}

function healthyStatus(overrides: Partial<IngestionConnectorStatus> = {}): IngestionConnectorStatus {
  return {
    provider: 'gmail',
    mode: 'oauth',
    consentGranted: true,
    connected: true,
    lastSyncAt: Date.parse('2026-02-24T11:30:00.000Z'),
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Mode selection
// ---------------------------------------------------------------------------

describe('resolveGmailIncrementalMode', () => {
  it('selects history_cursor when all capabilities are present', () => {
    const result = resolveGmailIncrementalMode({
      preferred: 'history_cursor',
      capabilities: caps(),
    });

    expect(result.activeMode).toBe('history_cursor');
    expect(result.requestedMode).toBe('history_cursor');
    expect(result.degraded).toBe(false);
    expect(result.fallbackReason).toBeNull();
  });

  it('selects query_after when explicitly requested', () => {
    const result = resolveGmailIncrementalMode({
      preferred: 'query_after',
      capabilities: caps(),
    });

    expect(result.activeMode).toBe('query_after');
    expect(result.degraded).toBe(false);
  });

  it('defaults to history_cursor when preferred is omitted', () => {
    const result = resolveGmailIncrementalMode({
      capabilities: caps(),
    });

    expect(result.requestedMode).toBe('history_cursor');
    expect(result.activeMode).toBe('history_cursor');
    expect(result.degraded).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Fallback scenarios
// ---------------------------------------------------------------------------

describe('resolveGmailIncrementalMode — fallbacks', () => {
  it('falls back when history ID is missing', () => {
    const result = resolveGmailIncrementalMode({
      preferred: 'history_cursor',
      capabilities: caps({ hasHistoryId: false }),
    });

    expect(result.activeMode).toBe('query_after');
    expect(result.degraded).toBe(true);
    expect(result.fallbackReason).toBe('history_id_missing');
  });

  it('falls back when history ID has expired', () => {
    const result = resolveGmailIncrementalMode({
      preferred: 'history_cursor',
      capabilities: caps({ historyIdExpired: true }),
    });

    expect(result.activeMode).toBe('query_after');
    expect(result.degraded).toBe(true);
    expect(result.fallbackReason).toBe('history_id_expired');
  });

  it('falls back when watch is not configured', () => {
    const result = resolveGmailIncrementalMode({
      preferred: 'history_cursor',
      capabilities: caps({ watchConfigured: false }),
    });

    expect(result.activeMode).toBe('query_after');
    expect(result.degraded).toBe(true);
    expect(result.fallbackReason).toBe('watch_not_configured');
  });

  it('falls back when OAuth scope is insufficient', () => {
    const result = resolveGmailIncrementalMode({
      preferred: 'history_cursor',
      capabilities: caps({ oauthScopeCoversHistory: false }),
    });

    expect(result.activeMode).toBe('query_after');
    expect(result.degraded).toBe(true);
    expect(result.fallbackReason).toBe('oauth_scope_insufficient');
  });

  it('prioritises OAuth scope check over history ID check', () => {
    const result = resolveGmailIncrementalMode({
      preferred: 'history_cursor',
      capabilities: caps({ oauthScopeCoversHistory: false, hasHistoryId: false }),
    });

    expect(result.fallbackReason).toBe('oauth_scope_insufficient');
  });
});

// ---------------------------------------------------------------------------
// toIncrementalHealthMeta
// ---------------------------------------------------------------------------

describe('toIncrementalHealthMeta', () => {
  it('strips the detail field and keeps mode fields', () => {
    const full: GmailIncrementalModeResult = {
      activeMode: 'query_after',
      requestedMode: 'history_cursor',
      degraded: true,
      fallbackReason: 'history_id_missing',
      detail: 'long detail string',
    };

    const meta = toIncrementalHealthMeta(full);

    expect(meta.activeMode).toBe('query_after');
    expect(meta.requestedMode).toBe('history_cursor');
    expect(meta.degraded).toBe(true);
    expect(meta.fallbackReason).toBe('history_id_missing');
    expect((meta as unknown as Record<string, unknown>)['detail']).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Sync health integration
// ---------------------------------------------------------------------------

describe('gmailSyncHealth — incremental mode integration', () => {
  const now = new Date('2026-02-24T12:00:00.000Z');

  it('adds incremental_mode_degraded issue when mode is degraded', () => {
    const modeResult = resolveGmailIncrementalMode({
      preferred: 'history_cursor',
      capabilities: caps({ hasHistoryId: false }),
    });

    const health = buildGmailSyncHealthSummary({
      status: healthyStatus(),
      incrementalMode: toIncrementalHealthMeta(modeResult),
      syncCursorSeconds: Math.floor(Date.parse('2026-02-24T11:29:00.000Z') / 1000),
      filterPolicy: 'transactions_only',
      now,
    });

    expect(health.incrementalMode).not.toBeNull();
    expect(health.incrementalMode?.degraded).toBe(true);
    expect(health.issues.map((i) => i.key)).toContain('incremental_mode_degraded');
    expect(health.state).toBe('degraded');
    expect(health.suggestedActions.some((a) => /history_cursor/i.test(a))).toBe(true);
  });

  it('does not add issue when incremental mode is healthy', () => {
    const modeResult = resolveGmailIncrementalMode({
      preferred: 'history_cursor',
      capabilities: caps(),
    });

    const health = buildGmailSyncHealthSummary({
      status: healthyStatus(),
      incrementalMode: toIncrementalHealthMeta(modeResult),
      syncCursorSeconds: Math.floor(Date.parse('2026-02-24T11:29:00.000Z') / 1000),
      filterPolicy: 'transactions_only',
      now,
    });

    expect(health.incrementalMode?.degraded).toBe(false);
    expect(health.issues.map((i) => i.key)).not.toContain('incremental_mode_degraded');
    expect(health.state).toBe('healthy');
  });

  it('returns null incrementalMode when not provided', () => {
    const health = buildGmailSyncHealthSummary({
      status: healthyStatus(),
      syncCursorSeconds: Math.floor(Date.parse('2026-02-24T11:29:00.000Z') / 1000),
      now,
    });

    expect(health.incrementalMode).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Ops release gate integration
// ---------------------------------------------------------------------------

describe('gmailSyncOpsReleaseGate — incremental mode', () => {
  const now = new Date('2026-02-24T12:00:00.000Z');

  it('reports incrementalMode check as warn when degraded', () => {
    const modeResult = resolveGmailIncrementalMode({
      preferred: 'history_cursor',
      capabilities: caps({ watchConfigured: false }),
    });

    const gate = buildGmailSyncOpsReleaseGateReport({
      incrementalMode: toIncrementalHealthMeta(modeResult),
      now,
    });

    expect(gate.checks.incrementalMode).toBe('warn');
    expect(gate.issues.some((i) => i.source === 'incremental_mode')).toBe(true);
    expect(gate.status).toBe('warn');
    expect(gate.decision).toBe('run_with_caution');
    expect(gate.recommendedActions.some((a) => /incremental mode/i.test(a))).toBe(true);
  });

  it('reports incrementalMode check as pass when mode is healthy', () => {
    const modeResult = resolveGmailIncrementalMode({
      preferred: 'history_cursor',
      capabilities: caps(),
    });

    const gate = buildGmailSyncOpsReleaseGateReport({
      incrementalMode: toIncrementalHealthMeta(modeResult),
      now,
    });

    expect(gate.checks.incrementalMode).toBe('pass');
    expect(gate.issues.some((i) => i.source === 'incremental_mode')).toBe(false);
  });

  it('reports incrementalMode check as missing when not provided', () => {
    const gate = buildGmailSyncOpsReleaseGateReport({ now });

    expect(gate.checks.incrementalMode).toBe('missing');
  });
});
