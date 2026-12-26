import type { AnalyticsEvent } from '@/analytics/events';
import {
  ICO_EXPERIMENT_DEFINITIONS,
  type ExperimentDefinition,
} from '@/experiments/assignment';
import type { ExperimentRolloutReadiness } from '@/experiments/rolloutReadiness';
import { buildExperimentPortfolioReadiness } from '@/experiments/rolloutReadiness';
import {
  buildExperimentTelemetryTrendReport,
  type ExperimentTelemetryTrendReport,
  type ExperimentTelemetryTrendSnapshot,
} from '@/experiments/reportingTrend';
import type { ExperimentRolloutConfig, RolloutConfigHealthReport } from '@/experiments/rolloutConfig';
import { buildRolloutConfigHealthReport } from '@/experiments/rolloutConfig';
import {
  buildExperimentTelemetryPortfolioReportFromAnalytics,
  type ExperimentTelemetryPortfolioReport,
} from '@/experiments/telemetryPipeline';

export interface ExperimentProgramHealthReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  totals: { experiments: number; ready: number; limited: number; notReady: number; trendFailing: number };
  issues: { source: 'portfolio_readiness' | 'telemetry_trend' | 'rollout_config'; severity: 'warning' | 'error'; message: string }[];
  recommendedActions: string[];
  rolloutCompliance?: RolloutConfigHealthReport | null;
}

export function buildExperimentProgramHealthReport(input: {
  readinessResults: ExperimentRolloutReadiness[];
  telemetryTrends?: ExperimentTelemetryTrendReport[] | null;
  rolloutConfigs?: ExperimentRolloutConfig[] | null;
  now?: Date;
}): ExperimentProgramHealthReport {
  const now = input.now ?? new Date();
  const issues: ExperimentProgramHealthReport['issues'] = [];
  const trends = input.telemetryTrends ?? [];

  for (const result of input.readinessResults) {
    if (result.readiness === 'not_ready') {
      issues.push({ source: 'portfolio_readiness', severity: 'error', message: `${result.experimentKey} is not ready for rollout.` });
    } else if (result.readiness === 'limited') {
      issues.push({ source: 'portfolio_readiness', severity: 'warning', message: `${result.experimentKey} is limited-ready; keep rollout constrained.` });
    }
    for (const blocker of result.blockers) {
      issues.push({ source: 'portfolio_readiness', severity: 'error', message: `${result.experimentKey}: ${blocker}` });
    }
    for (const warning of result.warnings) {
      issues.push({ source: 'portfolio_readiness', severity: 'warning', message: `${result.experimentKey}: ${warning}` });
    }
  }

  for (const trend of trends) {
    for (const issue of trend.issues) {
      issues.push({ source: 'telemetry_trend', severity: issue.severity, message: `${trend.experimentKey ?? 'unknown'}: ${issue.message}` });
    }
  }
  if (trends.length === 0) {
    issues.push({ source: 'telemetry_trend', severity: 'warning', message: 'No experiment telemetry trend reports provided.' });
  }

  const totals = {
    experiments: input.readinessResults.length,
    ready: input.readinessResults.filter((x) => x.readiness === 'ready').length,
    limited: input.readinessResults.filter((x) => x.readiness === 'limited').length,
    notReady: input.readinessResults.filter((x) => x.readiness === 'not_ready').length,
    trendFailing: trends.filter((x) => x.status === 'fail').length,
  };

  // Rollout config compliance
  let rolloutCompliance: RolloutConfigHealthReport | null = null;
  if (input.rolloutConfigs && input.rolloutConfigs.length > 0) {
    rolloutCompliance = buildRolloutConfigHealthReport(input.rolloutConfigs);
    for (const issue of rolloutCompliance.issues) {
      issues.push({ source: 'rollout_config', severity: issue.severity, message: issue.message });
    }
  }

  // Re-evaluate status after merging rollout config issues
  const hasErrorFinal = issues.some((i) => i.severity === 'error');
  const hasWarnFinal = issues.some((i) => i.severity === 'warning');
  const statusFinal: ExperimentProgramHealthReport['status'] = hasErrorFinal ? 'fail' : hasWarnFinal ? 'warn' : 'pass';

  const recommendedActions = [...new Set([
    ...(totals.notReady > 0 ? ['Hold broad rollout for experiments marked not_ready until blockers are cleared.'] : []),
    ...(totals.limited > 0 ? ['Keep limited-ready experiments capped while collecting more exposures.'] : []),
    ...(totals.trendFailing > 0 ? ['Investigate failing experiment telemetry trends (status regressions / exposure drops / new errors).'] : []),
    ...(rolloutCompliance && rolloutCompliance.disabledCount > 0 ? ['Review disabled experiments in rollout config — re-enable or remove stale entries.'] : []),
    ...(rolloutCompliance && rolloutCompliance.overrideCount > 0 ? ['Active rollout overrides detected — confirm they are intentional and time-bounded.'] : []),
  ])];

  return { generatedAt: now.toISOString(), status: statusFinal, totals, issues, recommendedActions, rolloutCompliance };
}

export interface ExperimentProgramHealthFromAnalytics {
  portfolio: ExperimentTelemetryPortfolioReport;
  readiness: ReturnType<typeof buildExperimentPortfolioReadiness>;
  telemetryTrends: ExperimentTelemetryTrendReport[];
  programHealth: ExperimentProgramHealthReport;
}

export function buildExperimentProgramHealthFromAnalytics(input: {
  analyticsEvents: Pick<AnalyticsEvent, 'name' | 'timestamp' | 'payload'>[];
  previousPortfolio?: ExperimentTelemetryPortfolioReport | null;
  definitions?: ExperimentDefinition[];
  rolloutConfigs?: ExperimentRolloutConfig[] | null;
  minExposureSample?: number;
  skewTolerancePct?: number;
  dedupeExposureWindowMs?: number;
  now?: Date;
}): ExperimentProgramHealthFromAnalytics {
  const now = input.now ?? new Date();
  const definitions = input.definitions ?? ICO_EXPERIMENT_DEFINITIONS;
  const portfolio = buildExperimentTelemetryPortfolioReportFromAnalytics({
    analyticsEvents: input.analyticsEvents,
    definitions,
    minExposureSample: input.minExposureSample,
    skewTolerancePct: input.skewTolerancePct,
    dedupeExposureWindowMs: input.dedupeExposureWindowMs,
    now,
  });
  const readiness = buildExperimentPortfolioReadiness({
    definitions,
    reports: portfolio.reports,
  });
  const previousByKey = new Map(
    (input.previousPortfolio?.reports ?? []).map((report) => [report.experimentKey, report]),
  );
  const previousTimestamp = input.previousPortfolio
    ? Date.parse(input.previousPortfolio.generatedAt)
    : Number.NaN;
  const fallbackPreviousTimestamp = Number.isFinite(previousTimestamp)
    ? previousTimestamp
    : Math.max(0, now.getTime() - 60_000);

  const telemetryTrends = portfolio.reports.map((report) => {
    const snapshots: ExperimentTelemetryTrendSnapshot[] = [];
    const previousReport = previousByKey.get(report.experimentKey);
    if (previousReport) {
      snapshots.push({
        timestamp: fallbackPreviousTimestamp,
        report: previousReport,
      });
    }
    snapshots.push({
      timestamp: now.getTime(),
      report,
    });
    return buildExperimentTelemetryTrendReport(snapshots);
  });

  const programHealth = buildExperimentProgramHealthReport({
    readinessResults: readiness.results,
    telemetryTrends,
    rolloutConfigs: input.rolloutConfigs,
    now,
  });

  return {
    portfolio,
    readiness,
    telemetryTrends,
    programHealth,
  };
}
