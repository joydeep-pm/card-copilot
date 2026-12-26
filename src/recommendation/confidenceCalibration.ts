import type { RecommendationConfidenceBand } from '@/recommendation/types';

export interface RecommendationConfidenceOutcomeSample {
  predictedScore: number;
  predictedBand?: RecommendationConfidenceBand;
  outcome: 'success' | 'failure' | 'unknown';
  merchantCategory?: string;
  channel?: string;
}

export interface RecommendationConfidenceCalibrationBucket {
  bucket: RecommendationConfidenceBand;
  samples: number;
  resolvedSamples: number;
  successes: number;
  successRate: number;
  averagePredictedScore: number | null;
  calibrationGap: number | null;
}

export interface RecommendationConfidenceCalibrationReport {
  samples: number;
  resolvedSamples: number;
  unknownOutcomeSamples: number;
  overallSuccessRate: number | null;
  averagePredictedScore: number | null;
  averageCalibrationGap: number | null;
  brierScore: number | null;
  buckets: RecommendationConfidenceCalibrationBucket[];
  status: 'pass' | 'warn' | 'fail';
  issues: string[];
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function round2(value: number | null): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return Math.round(value * 100) / 100;
}

function bandFromScore(score: number): RecommendationConfidenceBand {
  if (score >= 0.8) return 'high';
  if (score >= 0.5) return 'medium';
  return 'low';
}

export function buildRecommendationConfidenceCalibrationReport(
  samples: RecommendationConfidenceOutcomeSample[],
  options?: {
    minResolvedForChecks?: number;
    highBandWarnBelow?: number;
    lowBandWarnAbove?: number;
    brierWarnAbove?: number;
    brierFailAbove?: number;
  }
): RecommendationConfidenceCalibrationReport {
  const minResolvedForChecks = Math.max(1, options?.minResolvedForChecks ?? 5);
  const highBandWarnBelow = clamp01(options?.highBandWarnBelow ?? 0.65);
  const lowBandWarnAbove = clamp01(options?.lowBandWarnAbove ?? 0.45);
  const brierWarnAbove = clamp01(options?.brierWarnAbove ?? 0.25);
  const brierFailAbove = clamp01(options?.brierFailAbove ?? 0.4);

  const bucketSeed: Record<RecommendationConfidenceBand, {
    samples: number;
    resolvedSamples: number;
    successes: number;
    predictedScoreSum: number;
    calibrationGapSumAbs: number;
  }> = {
    high: { samples: 0, resolvedSamples: 0, successes: 0, predictedScoreSum: 0, calibrationGapSumAbs: 0 },
    medium: { samples: 0, resolvedSamples: 0, successes: 0, predictedScoreSum: 0, calibrationGapSumAbs: 0 },
    low: { samples: 0, resolvedSamples: 0, successes: 0, predictedScoreSum: 0, calibrationGapSumAbs: 0 },
  };

  let resolvedSamples = 0;
  let unknownOutcomeSamples = 0;
  let successes = 0;
  let predictedScoreSum = 0;
  let calibrationGapSumAbs = 0;
  let brierScoreSum = 0;

  for (const sample of samples) {
    const predictedScore = clamp01(sample.predictedScore);
    const bucket = sample.predictedBand ?? bandFromScore(predictedScore);
    const row = bucketSeed[bucket];
    row.samples += 1;

    if (sample.outcome === 'unknown') {
      unknownOutcomeSamples += 1;
      continue;
    }

    const actual = sample.outcome === 'success' ? 1 : 0;
    resolvedSamples += 1;
    row.resolvedSamples += 1;
    row.predictedScoreSum += predictedScore;
    if (actual === 1) {
      successes += 1;
      row.successes += 1;
    }
    predictedScoreSum += predictedScore;
    const gap = predictedScore - actual;
    calibrationGapSumAbs += Math.abs(gap);
    row.calibrationGapSumAbs += Math.abs(gap);
    brierScoreSum += gap * gap;
  }

  const buckets: RecommendationConfidenceCalibrationBucket[] = (['high', 'medium', 'low'] as const).map((bucket) => {
    const row = bucketSeed[bucket];
    const successRate = row.resolvedSamples > 0 ? row.successes / row.resolvedSamples : 0;
    const avgPredicted = row.resolvedSamples > 0 ? row.predictedScoreSum / row.resolvedSamples : null;
    return {
      bucket,
      samples: row.samples,
      resolvedSamples: row.resolvedSamples,
      successes: row.successes,
      successRate: round2(successRate) ?? 0,
      averagePredictedScore: round2(avgPredicted),
      calibrationGap: row.resolvedSamples > 0 && avgPredicted != null ? round2(avgPredicted - successRate) : null,
    };
  });

  const overallSuccessRate = resolvedSamples > 0 ? successes / resolvedSamples : null;
  const averagePredictedScore = resolvedSamples > 0 ? predictedScoreSum / resolvedSamples : null;
  const averageCalibrationGap = resolvedSamples > 0 ? calibrationGapSumAbs / resolvedSamples : null;
  const brierScore = resolvedSamples > 0 ? brierScoreSum / resolvedSamples : null;

  const issues: string[] = [];
  if (resolvedSamples === 0) {
    issues.push('No resolved recommendation outcomes available for confidence calibration.');
  } else if (resolvedSamples < minResolvedForChecks) {
    issues.push(`Low resolved sample size for confidence calibration (${resolvedSamples}).`);
  }

  const high = buckets.find((row) => row.bucket === 'high')!;
  const low = buckets.find((row) => row.bucket === 'low')!;
  if (high.resolvedSamples >= 3 && high.successRate < highBandWarnBelow) {
    issues.push(`High-confidence recommendations are underperforming (${Math.round(high.successRate * 100)}% success).`);
  }
  if (low.resolvedSamples >= 3 && low.successRate > lowBandWarnAbove) {
    issues.push(`Low-confidence recommendations succeed too often (${Math.round(low.successRate * 100)}%); confidence may be under-estimated.`);
  }
  if (brierScore != null) {
    if (brierScore > brierFailAbove) issues.push(`Confidence calibration Brier score is poor (${round2(brierScore)}).`);
    else if (brierScore > brierWarnAbove) issues.push(`Confidence calibration Brier score is above target (${round2(brierScore)}).`);
  }

  const status: RecommendationConfidenceCalibrationReport['status'] =
    issues.some((x) => x.includes('poor')) ? 'fail' : issues.length > 0 ? 'warn' : 'pass';

  return {
    samples: samples.length,
    resolvedSamples,
    unknownOutcomeSamples,
    overallSuccessRate: round2(overallSuccessRate),
    averagePredictedScore: round2(averagePredictedScore),
    averageCalibrationGap: round2(averageCalibrationGap),
    brierScore: round2(brierScore),
    buckets,
    status,
    issues,
  };
}
