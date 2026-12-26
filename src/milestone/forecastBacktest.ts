import type { MilestoneForecast, MilestoneRiskLevel } from '@/milestone/forecast';

export interface MilestoneForecastBacktestSample {
  forecastedAt: string | Date;
  forecast: Pick<
    MilestoneForecast,
    'milestoneId' | 'userCardId' | 'thresholdValue' | 'projectedFinalValue' | 'projectedGap' | 'completionProbability' | 'riskLevel'
  >;
  actualFinalValue: number;
  achieved: boolean;
  actualCompletedAt?: string | Date | null;
}

export interface MilestoneForecastBacktestIssue {
  key: 'high_gap_error' | 'probability_miscalibration' | 'at_risk_false_alarm';
  severity: 'warning' | 'error';
  message: string;
}

export interface MilestoneForecastBacktestReport {
  generatedAt: string;
  totalSamples: number;
  achievedCount: number;
  hitRatePct: number;
  meanAbsoluteGapError: number;
  meanSignedGapError: number;
  brierScore: number;
  countsByRisk: Record<MilestoneRiskLevel, number>;
  achievedByRisk: Record<MilestoneRiskLevel, number>;
  avgProbabilityByRisk: Record<MilestoneRiskLevel, number>;
  actualHitRateByRisk: Record<MilestoneRiskLevel, number>;
  worstGapSamples: {
    milestoneId: number;
    userCardId: number;
    riskLevel: MilestoneRiskLevel;
    projectedGap: number;
    actualGap: number;
    absGapError: number;
  }[];
  issues: MilestoneForecastBacktestIssue[];
  status: 'pass' | 'warn' | 'fail';
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function safeAvg(values: number[]): number {
  if (values.length === 0) return 0;
  return round2(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function initRiskRecord<T>(initial: T): Record<MilestoneRiskLevel, T> {
  return {
    on_track: initial,
    watch: initial,
    at_risk: initial,
    expired: initial,
  };
}

export function buildMilestoneForecastBacktestReport(
  samples: MilestoneForecastBacktestSample[],
  options?: { now?: Date; worstGapLimit?: number }
): MilestoneForecastBacktestReport {
  const now = options?.now ?? new Date();
  const worstGapLimit = Math.max(1, Math.min(options?.worstGapLimit ?? 5, 20));

  const countsByRisk = initRiskRecord(0);
  const achievedByRisk = initRiskRecord(0);
  const probByRisk: Record<MilestoneRiskLevel, number[]> = {
    on_track: [],
    watch: [],
    at_risk: [],
    expired: [],
  };
  const hitRateByRiskValues: Record<MilestoneRiskLevel, number[]> = {
    on_track: [],
    watch: [],
    at_risk: [],
    expired: [],
  };

  const absGapErrors: number[] = [];
  const signedGapErrors: number[] = [];
  const brierTerms: number[] = [];
  const worstGapSamples: MilestoneForecastBacktestReport['worstGapSamples'] = [];
  let achievedCount = 0;

  for (const sample of samples) {
    const forecast = sample.forecast;
    const risk = forecast.riskLevel;
    countsByRisk[risk] += 1;
    if (sample.achieved) {
      achievedByRisk[risk] += 1;
      achievedCount += 1;
    }

    const threshold = Math.max(1, forecast.thresholdValue);
    const actualGap = Math.max(0, threshold - Math.max(0, sample.actualFinalValue));
    const projectedGap = Math.max(0, forecast.projectedGap);
    const signedGapError = actualGap - projectedGap;
    const absGapError = Math.abs(signedGapError);

    absGapErrors.push(absGapError);
    signedGapErrors.push(signedGapError);

    const probability = Math.max(0, Math.min(1, forecast.completionProbability));
    const outcome = sample.achieved ? 1 : 0;
    brierTerms.push((probability - outcome) ** 2);

    probByRisk[risk].push(probability);
    hitRateByRiskValues[risk].push(outcome);

    worstGapSamples.push({
      milestoneId: forecast.milestoneId,
      userCardId: forecast.userCardId,
      riskLevel: risk,
      projectedGap: round2(projectedGap),
      actualGap: round2(actualGap),
      absGapError: round2(absGapError),
    });
  }

  const avgProbabilityByRisk = initRiskRecord(0);
  const actualHitRateByRisk = initRiskRecord(0);
  (Object.keys(avgProbabilityByRisk) as MilestoneRiskLevel[]).forEach((risk) => {
    avgProbabilityByRisk[risk] = safeAvg(probByRisk[risk]);
    actualHitRateByRisk[risk] = safeAvg(hitRateByRiskValues[risk]);
  });

  const totalSamples = samples.length;
  const hitRatePct = totalSamples === 0 ? 0 : round2((achievedCount / totalSamples) * 100);
  const meanAbsoluteGapError = safeAvg(absGapErrors);
  const meanSignedGapError = safeAvg(signedGapErrors);
  const brierScore = safeAvg(brierTerms);

  const issues: MilestoneForecastBacktestIssue[] = [];
  if (totalSamples > 0 && meanAbsoluteGapError > 15000) {
    issues.push({
      key: 'high_gap_error',
      severity: meanAbsoluteGapError > 30000 ? 'error' : 'warning',
      message: `Forecast gap error is high (MAE ₹${Math.round(meanAbsoluteGapError)}).`,
    });
  }
  if (totalSamples > 0 && brierScore > 0.2) {
    issues.push({
      key: 'probability_miscalibration',
      severity: brierScore > 0.3 ? 'error' : 'warning',
      message: `Forecast completion probabilities appear miscalibrated (Brier ${brierScore}).`,
    });
  }
  if (countsByRisk.at_risk >= 3) {
    const atRiskHitShare = achievedByRisk.at_risk / Math.max(1, countsByRisk.at_risk);
    if (atRiskHitShare > 0.85) {
      issues.push({
        key: 'at_risk_false_alarm',
        severity: atRiskHitShare > 0.95 ? 'error' : 'warning',
        message: `Most at-risk forecasts still hit (${achievedByRisk.at_risk}/${countsByRisk.at_risk}); thresholds may be too aggressive.`,
      });
    }
  }

  const status: MilestoneForecastBacktestReport['status'] =
    issues.some((issue) => issue.severity === 'error') ? 'fail' : issues.length > 0 ? 'warn' : 'pass';

  return {
    generatedAt: now.toISOString(),
    totalSamples,
    achievedCount,
    hitRatePct,
    meanAbsoluteGapError,
    meanSignedGapError,
    brierScore,
    countsByRisk,
    achievedByRisk,
    avgProbabilityByRisk,
    actualHitRateByRisk,
    worstGapSamples: worstGapSamples
      .sort((a, b) => b.absGapError - a.absGapError || a.milestoneId - b.milestoneId)
      .slice(0, worstGapLimit),
    issues,
    status,
  };
}
