import type { MilestoneCoverageTrendReport } from '@/milestone/coverageTrend';
import type { MilestoneForecastBacktestTrendReport } from '@/milestone/forecastBacktestTrend';
import type { NudgeDispatchAuditSummary } from '@/milestone/nudgeDispatchAudit';

export interface MilestoneProgramHealthReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  headline: { onTrackSignals: number; warningSignals: number; blockerSignals: number };
  checks: {
    coverageTrend: 'pass' | 'warn' | 'fail' | 'missing';
    forecastBacktestTrend: 'pass' | 'warn' | 'fail' | 'missing';
    nudgeDispatchAudit: 'pass' | 'warn' | 'fail' | 'missing';
  };
  issues: { source: 'coverage_trend' | 'forecast_backtest_trend' | 'nudge_dispatch'; severity: 'warning' | 'error'; message: string }[];
  recommendedActions: string[];
}

export function buildMilestoneProgramHealthReport(input: {
  coverageTrend?: MilestoneCoverageTrendReport | null;
  forecastBacktestTrend?: MilestoneForecastBacktestTrendReport | null;
  nudgeDispatchAudit?: NudgeDispatchAuditSummary | null;
  now?: Date;
}): MilestoneProgramHealthReport {
  const now = input.now ?? new Date();
  const checks: MilestoneProgramHealthReport['checks'] = {
    coverageTrend: input.coverageTrend?.status ?? 'missing',
    forecastBacktestTrend: input.forecastBacktestTrend?.status ?? 'missing',
    nudgeDispatchAudit: input.nudgeDispatchAudit ? (input.nudgeDispatchAudit.status === 'warn' ? 'warn' : 'pass') : 'missing',
  };
  const issues: MilestoneProgramHealthReport['issues'] = [];
  for (const issue of input.coverageTrend?.issues ?? []) {
    issues.push({ source: 'coverage_trend', severity: issue.severity, message: issue.message });
  }
  for (const issue of input.forecastBacktestTrend?.issues ?? []) {
    issues.push({ source: 'forecast_backtest_trend', severity: issue.severity, message: issue.message });
  }
  for (const message of input.nudgeDispatchAudit?.issues ?? []) {
    issues.push({ source: 'nudge_dispatch', severity: 'warning', message });
  }
  if (!input.coverageTrend) issues.push({ source: 'coverage_trend', severity: 'warning', message: 'Milestone coverage trend report missing.' });
  if (!input.forecastBacktestTrend) issues.push({ source: 'forecast_backtest_trend', severity: 'warning', message: 'Milestone forecast backtest trend report missing.' });
  if (!input.nudgeDispatchAudit) issues.push({ source: 'nudge_dispatch', severity: 'warning', message: 'Milestone nudge dispatch audit summary missing.' });

  const blockerSignals = issues.filter((i) => i.severity === 'error').length;
  const warningSignals = issues.filter((i) => i.severity === 'warning').length;
  const onTrackSignals = [checks.coverageTrend, checks.forecastBacktestTrend, checks.nudgeDispatchAudit].filter((s) => s === 'pass').length;
  const status: MilestoneProgramHealthReport['status'] = blockerSignals > 0 ? 'fail' : warningSignals > 0 ? 'warn' : 'pass';

  const recommendedActions = [...new Set([
    ...(input.coverageTrend?.status === 'fail' ? ['Fix milestone catalog coverage regressions before adding new nudges.'] : []),
    ...(input.forecastBacktestTrend?.status !== 'pass' ? ['Recalibrate milestone forecast thresholds/probabilities using backtest drift signals.'] : []),
    ...(input.nudgeDispatchAudit && input.nudgeDispatchAudit.suppressed > input.nudgeDispatchAudit.delivered
      ? ['Review milestone nudge cooldown/escalation settings; suppressions exceed deliveries.']
      : []),
  ])];

  return {
    generatedAt: now.toISOString(),
    status,
    headline: { onTrackSignals, warningSignals, blockerSignals },
    checks,
    issues,
    recommendedActions,
  };
}
