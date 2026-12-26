import type { GmailSyncRunPlan } from '@/remote/connectors/gmailSyncRunPlanner';

export interface GmailSyncRunPlannerTrendSnapshot {
  timestamp: number;
  plan: GmailSyncRunPlan;
}

export interface GmailSyncRunPlannerTrendIssue {
  key: 'priority_regression' | 'blocked_repeat' | 'reason_churn';
  severity: 'warning' | 'error';
  message: string;
}

export interface GmailSyncRunPlannerTrendReport {
  snapshots: number;
  baselineTimestamp: number | null;
  latestTimestamp: number | null;
  baselineReason: GmailSyncRunPlan['reason'] | null;
  latestReason: GmailSyncRunPlan['reason'] | null;
  blockedCount: number;
  immediateCount: number;
  issues: GmailSyncRunPlannerTrendIssue[];
  status: 'pass' | 'warn' | 'fail';
}

const PRIORITY_RANK: Record<GmailSyncRunPlan['priority'], number> = {
  blocked: 0,
  background: 1,
  soon: 2,
  immediate: 3,
};

export function buildGmailSyncRunPlannerTrendReport(
  snapshots: GmailSyncRunPlannerTrendSnapshot[],
  options?: { blockedRepeatWarn?: number }
): GmailSyncRunPlannerTrendReport {
  const sorted = [...snapshots].sort((a, b) => a.timestamp - b.timestamp);
  const issues: GmailSyncRunPlannerTrendIssue[] = [];
  if (sorted.length === 0) {
    return {
      snapshots: 0,
      baselineTimestamp: null,
      latestTimestamp: null,
      baselineReason: null,
      latestReason: null,
      blockedCount: 0,
      immediateCount: 0,
      issues,
      status: 'pass',
    };
  }

  const blockedCount = sorted.filter((s) => s.plan.priority === 'blocked').length;
  const immediateCount = sorted.filter((s) => s.plan.priority === 'immediate').length;
  const baseline = sorted[0].plan;
  const latest = sorted[sorted.length - 1].plan;

  if (PRIORITY_RANK[latest.priority] < PRIORITY_RANK[baseline.priority]) {
    issues.push({
      key: 'priority_regression',
      severity: latest.priority === 'blocked' ? 'error' : 'warning',
      message: `Run-plan priority regressed from ${baseline.priority} to ${latest.priority}.`,
    });
  }

  const blockedRepeatWarn = Math.max(2, options?.blockedRepeatWarn ?? 3);
  if (blockedCount >= blockedRepeatWarn) {
    issues.push({
      key: 'blocked_repeat',
      severity: blockedCount >= blockedRepeatWarn * 2 ? 'error' : 'warning',
      message: `Gmail sync remained blocked in ${blockedCount} snapshots.`,
    });
  }

  const reasonSet = new Set(sorted.map((s) => s.plan.reason));
  if (reasonSet.size >= 4) {
    issues.push({
      key: 'reason_churn',
      severity: 'warning',
      message: `Run-plan reasons churned across ${reasonSet.size} distinct states.`,
    });
  }

  const status: GmailSyncRunPlannerTrendReport['status'] =
    issues.some((i) => i.severity === 'error') ? 'fail' : issues.length > 0 ? 'warn' : 'pass';

  return {
    snapshots: sorted.length,
    baselineTimestamp: sorted[0].timestamp,
    latestTimestamp: sorted[sorted.length - 1].timestamp,
    baselineReason: baseline.reason,
    latestReason: latest.reason,
    blockedCount,
    immediateCount,
    issues,
    status,
  };
}

