import type { GmailSyncCursorPolicyDecision } from '@/remote/connectors/gmailSyncCursorPolicy';
import type { GmailSyncHealthSummary } from '@/remote/connectors/gmailSyncHealth';

export interface GmailSyncRunPlannerInput {
  nowMs: number;
  health: GmailSyncHealthSummary;
  cursorPolicy: GmailSyncCursorPolicyDecision;
  lastAttemptAtMs?: number | null;
  baseIntervalMinutes?: number;
  degradedRetryMinutes?: number;
  errorBackoffMinutes?: number;
}

export interface GmailSyncRunPlan {
  shouldRunNow: boolean;
  nextRunAtMs: number;
  priority: 'blocked' | 'background' | 'soon' | 'immediate';
  reason:
    | 'provider_unavailable'
    | 'consent_or_connect_required'
    | 'initial_sync'
    | 'cursor_reset_required'
    | 'degraded_retry'
    | 'error_backoff'
    | 'healthy_interval';
  recommendedActions: string[];
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function buildGmailSyncRunPlan(input: GmailSyncRunPlannerInput): GmailSyncRunPlan {
  const baseIntervalMinutes = Math.max(5, input.baseIntervalMinutes ?? 60);
  const degradedRetryMinutes = Math.max(2, input.degradedRetryMinutes ?? 15);
  const errorBackoffMinutes = Math.max(2, input.errorBackoffMinutes ?? 10);
  const nowMs = input.nowMs;
  const lastAttemptAtMs = input.lastAttemptAtMs ?? null;
  const health = input.health;
  const cursorPolicy = input.cursorPolicy;

  if (health.state === 'unavailable') {
    return {
      shouldRunNow: false,
      nextRunAtMs: nowMs + baseIntervalMinutes * 60_000,
      priority: 'blocked',
      reason: 'provider_unavailable',
      recommendedActions: unique([
        ...health.suggestedActions,
        'Keep Gmail sync disabled in this build until provider config is restored.',
      ]),
    };
  }

  if (health.state === 'consent_required' || health.state === 'disconnected') {
    return {
      shouldRunNow: false,
      nextRunAtMs: nowMs + baseIntervalMinutes * 60_000,
      priority: 'blocked',
      reason: 'consent_or_connect_required',
      recommendedActions: unique(health.suggestedActions),
    };
  }

  if (cursorPolicy.shouldResetCursor) {
    return {
      shouldRunNow: true,
      nextRunAtMs: nowMs,
      priority: 'immediate',
      reason: 'cursor_reset_required',
      recommendedActions: unique([
        ...health.suggestedActions,
        'Reset Gmail sync cursor before running incremental fetch.',
      ]),
    };
  }

  if (health.state === 'never_synced' || cursorPolicy.reason === 'initial_sync') {
    return {
      shouldRunNow: true,
      nextRunAtMs: nowMs,
      priority: 'immediate',
      reason: 'initial_sync',
      recommendedActions: unique([
        ...health.suggestedActions,
        'Run initial Gmail sync to establish cursor and baseline coverage.',
      ]),
    };
  }

  const hasHardError = health.issues.some((issue) => issue.severity === 'error');
  if (hasHardError) {
    const nextRunAtMs = Math.max(nowMs, (lastAttemptAtMs ?? nowMs) + errorBackoffMinutes * 60_000);
    return {
      shouldRunNow: nextRunAtMs <= nowMs,
      nextRunAtMs,
      priority: 'soon',
      reason: 'error_backoff',
      recommendedActions: unique(health.suggestedActions),
    };
  }

  if (health.state === 'degraded') {
    const nextRunAtMs = Math.max(nowMs, (lastAttemptAtMs ?? nowMs) + degradedRetryMinutes * 60_000);
    return {
      shouldRunNow: nextRunAtMs <= nowMs,
      nextRunAtMs,
      priority: 'soon',
      reason: 'degraded_retry',
      recommendedActions: unique(health.suggestedActions),
    };
  }

  const nextRunAtMs = Math.max(nowMs, (lastAttemptAtMs ?? nowMs) + baseIntervalMinutes * 60_000);
  return {
    shouldRunNow: nextRunAtMs <= nowMs,
    nextRunAtMs,
    priority: 'background',
    reason: 'healthy_interval',
    recommendedActions: unique(health.suggestedActions),
  };
}

