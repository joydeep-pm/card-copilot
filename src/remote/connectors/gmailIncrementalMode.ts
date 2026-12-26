/**
 * Gmail incremental sync mode selector.
 *
 * Determines whether Gmail ingestion should use query-based cursoring
 * (query_after) or history ID-based cursoring (history_cursor).
 * Falls back gracefully when history/watch is unavailable.
 *
 * ICO-02/16
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** The two supported incremental strategies. */
export type GmailIncrementalStrategy = 'query_after' | 'history_cursor';

/** Reasons the preferred strategy was not usable. */
export type GmailIncrementalFallbackReason =
  | 'history_id_missing'
  | 'history_id_expired'
  | 'watch_not_configured'
  | 'oauth_scope_insufficient'
  | 'runtime_error';

export interface GmailIncrementalModeResult {
  /** The strategy that will be used for the current sync run. */
  activeMode: GmailIncrementalStrategy;
  /** The strategy the caller originally requested (or the default). */
  requestedMode: GmailIncrementalStrategy;
  /** True when activeMode !== requestedMode. */
  degraded: boolean;
  /** Why the requested mode was not available (only set when degraded). */
  fallbackReason: GmailIncrementalFallbackReason | null;
  /** Human-readable explanation for ops/diagnostics. */
  detail: string;
}

// ---------------------------------------------------------------------------
// Capability probe input
// ---------------------------------------------------------------------------

export interface GmailIncrementalCapabilities {
  /** Whether we have a valid history ID stored from a previous sync. */
  hasHistoryId: boolean;
  /** True when the stored history ID has expired (Gmail purges after ~30d). */
  historyIdExpired?: boolean;
  /** True when a Cloud Pub/Sub watch is active for push notifications. */
  watchConfigured?: boolean;
  /** True when the granted OAuth scope covers history.list. */
  oauthScopeCoversHistory?: boolean;
}

// ---------------------------------------------------------------------------
// Selector
// ---------------------------------------------------------------------------

/**
 * Resolve the incremental mode that should be used for the next Gmail
 * sync run given the caller's preference and the current runtime
 * capabilities.
 *
 * This function is pure (no side effects) and can be called from any
 * context -- UI, background worker, or test.
 */
export function resolveGmailIncrementalMode(input: {
  preferred?: GmailIncrementalStrategy;
  capabilities: GmailIncrementalCapabilities;
}): GmailIncrementalModeResult {
  const requested: GmailIncrementalStrategy = input.preferred ?? 'history_cursor';

  // query_after is always available -- it is the baseline strategy.
  if (requested === 'query_after') {
    return {
      activeMode: 'query_after',
      requestedMode: 'query_after',
      degraded: false,
      fallbackReason: null,
      detail: 'Using query-based incremental sync (query_after).',
    };
  }

  // --- requested === 'history_cursor' -- validate capabilities ----------

  const caps = input.capabilities;

  if (caps.oauthScopeCoversHistory === false) {
    return fallback(requested, 'oauth_scope_insufficient',
      'OAuth scope does not cover gmail.readonly / history.list; falling back to query_after.');
  }

  if (!caps.hasHistoryId) {
    return fallback(requested, 'history_id_missing',
      'No stored history ID available; falling back to query_after for this run.');
  }

  if (caps.historyIdExpired) {
    return fallback(requested, 'history_id_expired',
      'Stored history ID has expired (>30 days); falling back to query_after.');
  }

  if (caps.watchConfigured === false) {
    return fallback(requested, 'watch_not_configured',
      'Pub/Sub watch is not configured; history_cursor is available but push delivery is not. Falling back to query_after.');
  }

  // All capability checks passed.
  return {
    activeMode: 'history_cursor',
    requestedMode: 'history_cursor',
    degraded: false,
    fallbackReason: null,
    detail: 'Using history-based incremental sync (history_cursor).',
  };
}

// ---------------------------------------------------------------------------
// Health annotation helper
// ---------------------------------------------------------------------------

/**
 * Build a compact sync-health metadata fragment from a resolved mode
 * result.  This is designed to be attached to `GmailSyncHealthSummary`
 * so that ops dashboards and the ICO status snapshot can surface
 * degraded-mode warnings.
 */
export interface GmailIncrementalHealthMeta {
  activeMode: GmailIncrementalStrategy;
  requestedMode: GmailIncrementalStrategy;
  degraded: boolean;
  fallbackReason: GmailIncrementalFallbackReason | null;
}

export function toIncrementalHealthMeta(
  result: GmailIncrementalModeResult,
): GmailIncrementalHealthMeta {
  return {
    activeMode: result.activeMode,
    requestedMode: result.requestedMode,
    degraded: result.degraded,
    fallbackReason: result.fallbackReason,
  };
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function fallback(
  requested: GmailIncrementalStrategy,
  reason: GmailIncrementalFallbackReason,
  detail: string,
): GmailIncrementalModeResult {
  return {
    activeMode: 'query_after',
    requestedMode: requested,
    degraded: true,
    fallbackReason: reason,
    detail,
  };
}
