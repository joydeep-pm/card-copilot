import { buildGmailSyncCursorPolicyDecision } from '@/remote/connectors/gmailSyncCursorPolicy';

describe('remote/connectors/gmailSyncCursorPolicy', () => {
  const nowMs = Date.parse('2026-02-24T12:00:00.000Z');
  const nowSeconds = Math.floor(nowMs / 1000);

  it('returns initial sync when cursor is absent', () => {
    const decision = buildGmailSyncCursorPolicyDecision({
      nowMs,
      lastSyncAtMs: null,
      previousCursorSeconds: null,
      lookbackDays: 7,
    });

    expect(decision.reason).toBe('initial_sync');
    expect(decision.nextQueryCursorSeconds).toBeNull();
    expect(decision.shouldResetCursor).toBe(false);
    expect(decision.windowStartSeconds).toBe(nowSeconds - 7 * 24 * 60 * 60);
  });

  it('applies backoff to a valid cursor', () => {
    const previousCursorSeconds = nowSeconds - 600;
    const decision = buildGmailSyncCursorPolicyDecision({
      nowMs,
      lastSyncAtMs: nowMs - 60_000,
      previousCursorSeconds,
      backoffSeconds: 120,
      lookbackDays: 14,
    });

    expect(decision.reason).toBe('cursor_backoff');
    expect(decision.shouldResetCursor).toBe(false);
    expect(decision.nextQueryCursorSeconds).toBe(previousCursorSeconds - 120);
  });

  it('reuses cursor when backoff is zero', () => {
    const previousCursorSeconds = nowSeconds - 600;
    const decision = buildGmailSyncCursorPolicyDecision({
      nowMs,
      lastSyncAtMs: nowMs - 60_000,
      previousCursorSeconds,
      backoffSeconds: 0,
    });

    expect(decision.reason).toBe('reuse_cursor');
    expect(decision.nextQueryCursorSeconds).toBe(previousCursorSeconds);
    expect(decision.shouldResetCursor).toBe(false);
  });

  it('resets future or stale cursors', () => {
    const future = buildGmailSyncCursorPolicyDecision({
      nowMs,
      lastSyncAtMs: nowMs - 60_000,
      previousCursorSeconds: nowSeconds + 120,
    });
    expect(future.reason).toBe('future_cursor_reset');
    expect(future.shouldResetCursor).toBe(true);
    expect(future.nextQueryCursorSeconds).toBeNull();

    const stale = buildGmailSyncCursorPolicyDecision({
      nowMs,
      lastSyncAtMs: nowMs - 60_000,
      previousCursorSeconds: nowSeconds - 40 * 24 * 60 * 60,
      maxCursorAgeDays: 30,
    });
    expect(stale.reason).toBe('stale_cursor_reset');
    expect(stale.shouldResetCursor).toBe(true);
    expect(stale.nextQueryCursorSeconds).toBeNull();
  });
});
