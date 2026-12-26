import type { GmailSyncCursorPolicyDecision } from '@/remote/connectors/gmailSyncCursorPolicy';
import type { GmailSyncHealthSummary } from '@/remote/connectors/gmailSyncHealth';
import { buildGmailSyncRunPlan } from '@/remote/connectors/gmailSyncRunPlanner';

function health(overrides: Partial<GmailSyncHealthSummary> = {}): GmailSyncHealthSummary {
  return {
    provider: 'gmail',
    state: 'healthy',
    severity: 'info',
    filterPolicy: 'transactions_only',
    syncLagMinutes: 20,
    cursorLagMinutes: 20,
    cursorAheadMinutes: null,
    lastError: null,
    incrementalMode: null,
    issues: [],
    suggestedActions: [],
    runSummary: null,
    ...overrides,
  };
}

function cursor(overrides: Partial<GmailSyncCursorPolicyDecision> = {}): GmailSyncCursorPolicyDecision {
  return {
    nextQueryCursorSeconds: 123,
    shouldResetCursor: false,
    reason: 'reuse_cursor',
    windowStartSeconds: 1,
    ...overrides,
  };
}

describe('remote/connectors/gmailSyncRunPlanner', () => {
  const nowMs = Date.parse('2026-02-24T12:00:00.000Z');

  it('blocks when consent/connect is required', () => {
    const plan = buildGmailSyncRunPlan({
      nowMs,
      health: health({ state: 'consent_required', suggestedActions: ['Enable consent.'] }),
      cursorPolicy: cursor(),
    });

    expect(plan.priority).toBe('blocked');
    expect(plan.shouldRunNow).toBe(false);
    expect(plan.reason).toBe('consent_or_connect_required');
  });

  it('runs immediately for initial sync or cursor reset', () => {
    const initial = buildGmailSyncRunPlan({
      nowMs,
      health: health({ state: 'never_synced' }),
      cursorPolicy: cursor({ reason: 'initial_sync', nextQueryCursorSeconds: null }),
    });
    expect(initial.shouldRunNow).toBe(true);
    expect(initial.reason).toBe('initial_sync');

    const reset = buildGmailSyncRunPlan({
      nowMs,
      health: health(),
      cursorPolicy: cursor({ shouldResetCursor: true, reason: 'stale_cursor_reset', nextQueryCursorSeconds: null }),
    });
    expect(reset.shouldRunNow).toBe(true);
    expect(reset.reason).toBe('cursor_reset_required');
  });

  it('applies error/degraded backoff windows', () => {
    const errorPlan = buildGmailSyncRunPlan({
      nowMs,
      lastAttemptAtMs: nowMs,
      health: health({
        state: 'degraded',
        issues: [{ key: 'cursor_in_future', severity: 'error', message: 'cursor future' }],
      }),
      cursorPolicy: cursor(),
      errorBackoffMinutes: 10,
    });
    expect(errorPlan.reason).toBe('error_backoff');
    expect(errorPlan.shouldRunNow).toBe(false);

    const degradedPlan = buildGmailSyncRunPlan({
      nowMs,
      lastAttemptAtMs: nowMs - 20 * 60_000,
      health: health({ state: 'degraded', issues: [{ key: 'stale_sync', severity: 'warning', message: 'stale' }] }),
      cursorPolicy: cursor(),
      degradedRetryMinutes: 15,
    });
    expect(degradedPlan.reason).toBe('degraded_retry');
    expect(degradedPlan.shouldRunNow).toBe(true);
  });
});
