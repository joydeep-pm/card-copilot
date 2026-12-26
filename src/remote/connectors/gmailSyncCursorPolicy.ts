export interface GmailSyncCursorPolicyInput {
  nowMs: number;
  lastSyncAtMs: number | null;
  previousCursorSeconds: number | null;
  lookbackDays?: number;
  backoffSeconds?: number;
  maxCursorAgeDays?: number;
}

export interface GmailSyncCursorPolicyDecision {
  nextQueryCursorSeconds: number | null;
  shouldResetCursor: boolean;
  reason: 'initial_sync' | 'reuse_cursor' | 'cursor_backoff' | 'stale_cursor_reset' | 'future_cursor_reset';
  windowStartSeconds: number;
}

export function buildGmailSyncCursorPolicyDecision(
  input: GmailSyncCursorPolicyInput
): GmailSyncCursorPolicyDecision {
  const lookbackDays = Math.max(1, input.lookbackDays ?? 14);
  const backoffSeconds = Math.max(0, input.backoffSeconds ?? 120);
  const maxCursorAgeDays = Math.max(1, input.maxCursorAgeDays ?? 30);
  const nowSeconds = Math.floor(input.nowMs / 1000);
  const windowStartSeconds = nowSeconds - lookbackDays * 24 * 60 * 60;
  const maxCursorAgeSeconds = maxCursorAgeDays * 24 * 60 * 60;

  if (!input.previousCursorSeconds || input.previousCursorSeconds <= 0) {
    return {
      nextQueryCursorSeconds: null,
      shouldResetCursor: false,
      reason: 'initial_sync',
      windowStartSeconds,
    };
  }

  if (input.previousCursorSeconds > nowSeconds + 60) {
    return {
      nextQueryCursorSeconds: null,
      shouldResetCursor: true,
      reason: 'future_cursor_reset',
      windowStartSeconds,
    };
  }

  const cursorAgeSeconds = nowSeconds - input.previousCursorSeconds;
  if (cursorAgeSeconds > maxCursorAgeSeconds) {
    return {
      nextQueryCursorSeconds: null,
      shouldResetCursor: true,
      reason: 'stale_cursor_reset',
      windowStartSeconds,
    };
  }

  const backoffCursor = Math.max(windowStartSeconds, input.previousCursorSeconds - backoffSeconds);
  const reason = backoffCursor === input.previousCursorSeconds ? 'reuse_cursor' : 'cursor_backoff';
  return {
    nextQueryCursorSeconds: backoffCursor,
    shouldResetCursor: false,
    reason,
    windowStartSeconds,
  };
}

