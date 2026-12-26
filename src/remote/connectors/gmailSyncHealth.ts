import type { IngestionConnectorIssue, IngestionConnectorStatus, IngestionRunResult } from './types';
import type { GmailIncrementalHealthMeta } from './gmailIncrementalMode';

export interface GmailSyncHealthIssue {
  key:
    | 'provider_unavailable'
    | 'consent_required'
    | 'connector_disconnected'
    | 'never_synced'
    | 'stale_sync'
    | 'cursor_missing'
    | 'cursor_in_future'
    | 'cursor_stale'
    | 'last_error_present'
    | 'sync_run_skipped'
    | 'sync_run_failed'
    | 'incremental_mode_degraded';
  severity: 'info' | 'warning' | 'error';
  message: string;
}

export interface GmailSyncHealthSummary {
  provider: 'gmail';
  state:
    | 'unavailable'
    | 'consent_required'
    | 'disconnected'
    | 'never_synced'
    | 'healthy'
    | 'degraded';
  severity: 'info' | 'warning' | 'error';
  filterPolicy: string | null;
  syncLagMinutes: number | null;
  cursorLagMinutes: number | null;
  cursorAheadMinutes: number | null;
  lastError: string | null;
  incrementalMode: GmailIncrementalHealthMeta | null;
  issues: GmailSyncHealthIssue[];
  suggestedActions: string[];
  runSummary: {
    created: number;
    scanned: number | null;
    duplicates: number | null;
    ambiguous: number | null;
    failed: number | null;
    skippedReason: IngestionConnectorIssue | null;
  } | null;
}

export interface BuildGmailSyncHealthInput {
  status: IngestionConnectorStatus;
  now?: Date;
  lastRun?: IngestionRunResult | null;
  lastError?: string | null;
  syncCursorSeconds?: number | null;
  filterPolicy?: string | null;
  incrementalMode?: GmailIncrementalHealthMeta | null;
  expectedSyncIntervalMinutes?: number;
  staleSyncMultiplier?: number;
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function minutesSince(nowMs: number, timestampMs: number | null): number | null {
  if (timestampMs == null) return null;
  return Math.max(0, Math.round((nowMs - timestampMs) / 60000));
}

function minutesFromCursorSeconds(nowMs: number, cursorSeconds: number | null): number | null {
  if (cursorSeconds == null) return null;
  return minutesSince(nowMs, cursorSeconds * 1000);
}

export function buildGmailSyncHealthSummary(input: BuildGmailSyncHealthInput): GmailSyncHealthSummary {
  const nowMs = (input.now ?? new Date()).getTime();
  const expectedSyncIntervalMinutes = Math.max(5, input.expectedSyncIntervalMinutes ?? 60);
  const staleSyncMultiplier = Math.max(2, input.staleSyncMultiplier ?? 3);
  const staleSyncThresholdMinutes = expectedSyncIntervalMinutes * staleSyncMultiplier;

  const syncLagMinutes = minutesSince(nowMs, input.status.lastSyncAt);
  const cursorLagMinutes = minutesFromCursorSeconds(nowMs, input.syncCursorSeconds ?? null);
  const cursorAheadMinutes =
    input.syncCursorSeconds != null
      ? Math.max(0, Math.round(((input.syncCursorSeconds * 1000) - nowMs) / 60000))
      : null;

  const issues: GmailSyncHealthIssue[] = [];
  const actions: string[] = [];
  const lastError = input.lastError?.trim() || null;

  if (input.status.mode === 'unavailable') {
    issues.push({
      key: 'provider_unavailable',
      severity: 'error',
      message: input.status.detail || 'Google auth is not configured in this build.',
    });
    actions.push('Configure Google client IDs for Gmail sync support.');
  }

  if (!input.status.consentGranted) {
    issues.push({
      key: 'consent_required',
      severity: 'warning',
      message: 'Gmail sync consent is off.',
    });
    actions.push('Ask the user to enable Gmail data access consent.');
  }

  if (input.status.consentGranted && !input.status.connected && input.status.mode !== 'unavailable') {
    issues.push({
      key: 'connector_disconnected',
      severity: 'warning',
      message: 'Gmail connector is disconnected.',
    });
    actions.push('Reconnect Gmail OAuth session from Settings > AI & Data Controls.');
  }

  if (input.status.connected && input.status.lastSyncAt == null) {
    issues.push({
      key: 'never_synced',
      severity: 'info',
      message: 'Gmail connector is connected but has not completed a sync yet.',
    });
    actions.push('Run an initial Gmail sync.');
  }

  if (syncLagMinutes != null && syncLagMinutes > staleSyncThresholdMinutes) {
    issues.push({
      key: 'stale_sync',
      severity: 'warning',
      message: `Last Gmail sync is stale (${syncLagMinutes} minutes ago).`,
    });
    actions.push('Trigger a Gmail sync and inspect connector health if it fails again.');
  }

  if (input.status.connected && input.status.lastSyncAt != null && input.syncCursorSeconds == null) {
    issues.push({
      key: 'cursor_missing',
      severity: 'warning',
      message: 'Sync cursor is missing even though Gmail sync has run before.',
    });
    actions.push('Reset and rebuild Gmail sync cursor on the next run.');
  }

  if (cursorAheadMinutes != null && cursorAheadMinutes > 1) {
    issues.push({
      key: 'cursor_in_future',
      severity: 'error',
      message: `Sync cursor is in the future by ${cursorAheadMinutes} minute(s).`,
    });
    actions.push('Clear the Gmail sync cursor and retry.');
  }

  if (cursorLagMinutes != null && cursorLagMinutes > (staleSyncThresholdMinutes * 4)) {
    issues.push({
      key: 'cursor_stale',
      severity: 'warning',
      message: `Sync cursor looks stale (${cursorLagMinutes} minutes old).`,
    });
    actions.push('Review Gmail filter policy and cursor progression diagnostics.');
  }

  if (lastError) {
    issues.push({
      key: 'last_error_present',
      severity: 'warning',
      message: `Last Gmail sync error: ${lastError}`,
    });
    actions.push('Inspect the last Gmail sync error and retry once.');
  }

  if (input.lastRun?.skippedReason) {
    issues.push({
      key: 'sync_run_skipped',
      severity: 'warning',
      message: `Last sync run was skipped (${input.lastRun.skippedReason}).`,
    });
  }

  if ((input.lastRun?.failed ?? 0) > 0) {
    issues.push({
      key: 'sync_run_failed',
      severity: 'warning',
      message: `Last sync run had ${input.lastRun?.failed} failed item(s).`,
    });
    actions.push('Inspect failed Gmail parses and parser-review inbox candidates.');
  }

  if (input.incrementalMode?.degraded) {
    const reason = input.incrementalMode.fallbackReason ?? 'unknown';
    issues.push({
      key: 'incremental_mode_degraded',
      severity: 'warning',
      message: `Incremental sync degraded from ${input.incrementalMode.requestedMode} to ${input.incrementalMode.activeMode} (${reason}).`,
    });
    actions.push('Investigate history_cursor prerequisites: OAuth scope, stored history ID, Pub/Sub watch.');
  }

  const severity: GmailSyncHealthSummary['severity'] =
    issues.some((issue) => issue.severity === 'error')
      ? 'error'
      : issues.some((issue) => issue.severity === 'warning')
        ? 'warning'
        : 'info';

  let state: GmailSyncHealthSummary['state'] = 'healthy';
  if (input.status.mode === 'unavailable') state = 'unavailable';
  else if (!input.status.consentGranted) state = 'consent_required';
  else if (!input.status.connected) state = 'disconnected';
  else if (input.status.lastSyncAt == null) state = 'never_synced';
  else if (severity !== 'info') state = 'degraded';

  return {
    provider: 'gmail',
    state,
    severity,
    filterPolicy: input.filterPolicy ?? null,
    incrementalMode: input.incrementalMode ?? null,
    syncLagMinutes,
    cursorLagMinutes,
    cursorAheadMinutes,
    lastError,
    issues,
    suggestedActions: uniqueStrings(actions),
    runSummary: input.lastRun
      ? {
          created: input.lastRun.created,
          scanned: input.lastRun.scanned ?? null,
          duplicates: input.lastRun.duplicates ?? null,
          ambiguous: input.lastRun.ambiguous ?? null,
          failed: input.lastRun.failed ?? null,
          skippedReason: input.lastRun.skippedReason ?? null,
        }
      : null,
  };
}

