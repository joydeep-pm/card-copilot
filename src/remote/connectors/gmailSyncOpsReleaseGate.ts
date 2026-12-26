import type { GmailSyncHealthTrendReport } from '@/remote/connectors/gmailSyncHealthTrend';
import type { GmailSyncRunPlannerTrendReport } from '@/remote/connectors/gmailSyncRunPlannerTrend';
import type { GmailIncrementalHealthMeta } from './gmailIncrementalMode';

export interface GmailSyncOpsReleaseGateReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  decision: 'run_normally' | 'run_with_caution' | 'pause_and_fix';
  checks: {
    healthTrend: 'pass' | 'warn' | 'fail' | 'missing';
    runPlanTrend: 'pass' | 'warn' | 'fail' | 'missing';
    incrementalMode: 'pass' | 'warn' | 'missing';
  };
  issues: { source: 'health_trend' | 'run_plan_trend' | 'incremental_mode'; severity: 'warning' | 'error'; message: string }[];
  recommendedActions: string[];
}

export function buildGmailSyncOpsReleaseGateReport(input: {
  healthTrend?: GmailSyncHealthTrendReport | null;
  runPlanTrend?: GmailSyncRunPlannerTrendReport | null;
  incrementalMode?: GmailIncrementalHealthMeta | null;
  now?: Date;
}): GmailSyncOpsReleaseGateReport {
  const now = input.now ?? new Date();
  const incrementalModeCheck: 'pass' | 'warn' | 'missing' =
    !input.incrementalMode ? 'missing'
    : input.incrementalMode.degraded ? 'warn'
    : 'pass';
  const checks = {
    healthTrend: input.healthTrend?.status ?? 'missing',
    runPlanTrend: input.runPlanTrend?.status ?? 'missing',
    incrementalMode: incrementalModeCheck,
  } as GmailSyncOpsReleaseGateReport['checks'];

  const issues: GmailSyncOpsReleaseGateReport['issues'] = [];
  if (!input.healthTrend) {
    issues.push({ source: 'health_trend', severity: 'warning', message: 'Gmail sync health trend report missing.' });
  } else {
    for (const issue of input.healthTrend.issues) {
      issues.push({ source: 'health_trend', severity: issue.severity, message: issue.message });
    }
  }
  if (!input.runPlanTrend) {
    issues.push({ source: 'run_plan_trend', severity: 'warning', message: 'Gmail sync run-plan trend report missing.' });
  } else {
    for (const issue of input.runPlanTrend.issues) {
      issues.push({ source: 'run_plan_trend', severity: issue.severity, message: issue.message });
    }
  }
  if (input.incrementalMode?.degraded) {
    const reason = input.incrementalMode.fallbackReason ?? 'unknown';
    issues.push({
      source: 'incremental_mode',
      severity: 'warning',
      message: `Gmail incremental sync degraded to ${input.incrementalMode.activeMode} (${reason}).`,
    });
  }

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarn = issues.some((i) => i.severity === 'warning');
  const decision: GmailSyncOpsReleaseGateReport['decision'] = hasError
    ? 'pause_and_fix'
    : hasWarn
      ? 'run_with_caution'
      : 'run_normally';
  const status: GmailSyncOpsReleaseGateReport['status'] =
    decision === 'pause_and_fix' ? 'fail' : decision === 'run_with_caution' ? 'warn' : 'pass';

  const recommendedActions = [...new Set([
    ...(!input.healthTrend ? ['Generate Gmail sync health trend report before automation rollout.'] : []),
    ...(!input.runPlanTrend ? ['Generate Gmail sync run-plan trend report before automation rollout.'] : []),
    ...issues
      .filter((i) => i.severity === 'error')
      .map((i) => `Resolve Gmail sync ${i.source === 'health_trend' ? 'health' : 'run-plan'} issue before enabling continuous sync.`),
    ...(input.runPlanTrend && input.runPlanTrend.blockedCount > 0
      ? ['Review repeated blocked Gmail sync states (consent/connect/provider) before increasing sync cadence.']
      : []),
    ...(input.incrementalMode?.degraded
      ? ['Resolve Gmail incremental mode fallback: check OAuth scope, history ID, and Pub/Sub watch configuration.']
      : []),
  ])];

  return {
    generatedAt: now.toISOString(),
    status,
    decision,
    checks,
    issues,
    recommendedActions,
  };
}
