import type { MilestoneForecastBacktestReport } from '@/milestone/forecastBacktest';

export interface MilestoneForecastBacktestTrendSnapshot {
  timestamp: number;
  report: MilestoneForecastBacktestReport;
}

export interface MilestoneForecastBacktestTrendIssue {
  key: 'gap_error_regression' | 'brier_regression' | 'at_risk_false_alarm_regression';
  severity: 'warning' | 'error';
  message: string;
}

export interface MilestoneForecastBacktestTrendReport {
  snapshots: number;
  baselineTimestamp: number | null;
  latestTimestamp: number | null;
  baselineMae: number | null;
  latestMae: number | null;
  maeDelta: number | null;
  baselineBrier: number | null;
  latestBrier: number | null;
  brierDelta: number | null;
  baselineAtRiskHitRate: number | null;
  latestAtRiskHitRate: number | null;
  atRiskHitRateDelta: number | null;
  issues: MilestoneForecastBacktestTrendIssue[];
  status: 'pass' | 'warn' | 'fail';
}

export function buildMilestoneForecastBacktestTrendReport(
  snapshots: MilestoneForecastBacktestTrendSnapshot[],
  options?: { maeWarnDelta?: number; maeErrorDelta?: number; brierWarnDelta?: number; brierErrorDelta?: number }
): MilestoneForecastBacktestTrendReport {
  const sorted = [...snapshots].sort((a, b) => a.timestamp - b.timestamp);
  const issues: MilestoneForecastBacktestTrendIssue[] = [];
  if (sorted.length === 0) {
    return {
      snapshots: 0,
      baselineTimestamp: null,
      latestTimestamp: null,
      baselineMae: null,
      latestMae: null,
      maeDelta: null,
      baselineBrier: null,
      latestBrier: null,
      brierDelta: null,
      baselineAtRiskHitRate: null,
      latestAtRiskHitRate: null,
      atRiskHitRateDelta: null,
      issues,
      status: 'pass',
    };
  }

  const baseline = sorted[0].report;
  const latest = sorted[sorted.length - 1].report;
  const maeDelta = latest.meanAbsoluteGapError - baseline.meanAbsoluteGapError;
  const brierDelta = latest.brierScore - baseline.brierScore;
  const baselineAtRiskHitRate = baseline.actualHitRateByRisk.at_risk;
  const latestAtRiskHitRate = latest.actualHitRateByRisk.at_risk;
  const atRiskHitRateDelta = latestAtRiskHitRate - baselineAtRiskHitRate;

  const maeWarn = options?.maeWarnDelta ?? 5000;
  const maeError = options?.maeErrorDelta ?? 15000;
  if (maeDelta >= maeWarn) {
    issues.push({
      key: 'gap_error_regression',
      severity: maeDelta >= maeError ? 'error' : 'warning',
      message: `Milestone forecast gap MAE regressed by ₹${Math.round(maeDelta)}.`,
    });
  }

  const brierWarn = options?.brierWarnDelta ?? 0.05;
  const brierError = options?.brierErrorDelta ?? 0.12;
  if (brierDelta >= brierWarn) {
    issues.push({
      key: 'brier_regression',
      severity: brierDelta >= brierError ? 'error' : 'warning',
      message: `Milestone forecast Brier score regressed by ${Math.round(brierDelta * 100) / 100}.`,
    });
  }

  if (baseline.countsByRisk.at_risk >= 3 && latest.countsByRisk.at_risk >= 3 && atRiskHitRateDelta >= 0.25) {
    issues.push({
      key: 'at_risk_false_alarm_regression',
      severity: atRiskHitRateDelta >= 0.45 ? 'error' : 'warning',
      message: `At-risk forecast hit rate increased by ${Math.round(atRiskHitRateDelta * 100)} points; false alarms may be rising.`,
    });
  }

  const status: MilestoneForecastBacktestTrendReport['status'] =
    issues.some((x) => x.severity === 'error') ? 'fail' : issues.length > 0 ? 'warn' : 'pass';

  return {
    snapshots: sorted.length,
    baselineTimestamp: sorted[0].timestamp,
    latestTimestamp: sorted[sorted.length - 1].timestamp,
    baselineMae: baseline.meanAbsoluteGapError,
    latestMae: latest.meanAbsoluteGapError,
    maeDelta,
    baselineBrier: baseline.brierScore,
    latestBrier: latest.brierScore,
    brierDelta,
    baselineAtRiskHitRate,
    latestAtRiskHitRate,
    atRiskHitRateDelta,
    issues,
    status,
  };
}

