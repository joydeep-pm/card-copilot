import { buildRecommendationConfidenceCalibrationReport, type RecommendationConfidenceOutcomeSample } from '@/recommendation/confidenceCalibration';

function outcome(overrides: Partial<RecommendationConfidenceOutcomeSample>): RecommendationConfidenceOutcomeSample {
  return {
    predictedScore: 0.85,
    predictedBand: 'high',
    outcome: 'success',
    merchantCategory: 'dining',
    channel: 'online',
    ...overrides,
  };
}

describe('recommendation/confidenceCalibration', () => {
  it('builds bucket-level calibration metrics and flags over/under-confidence', () => {
    const report = buildRecommendationConfidenceCalibrationReport([
      outcome({ predictedScore: 0.9, predictedBand: 'high', outcome: 'failure' }),
      outcome({ predictedScore: 0.88, predictedBand: 'high', outcome: 'failure' }),
      outcome({ predictedScore: 0.82, predictedBand: 'high', outcome: 'success' }),
      outcome({ predictedScore: 0.25, predictedBand: 'low', outcome: 'success' }),
      outcome({ predictedScore: 0.2, predictedBand: 'low', outcome: 'success' }),
      outcome({ predictedScore: 0.15, predictedBand: 'low', outcome: 'failure' }),
      outcome({ predictedScore: 0.6, predictedBand: 'medium', outcome: 'unknown' }),
    ], { minResolvedForChecks: 3 });

    expect(report.samples).toBe(7);
    expect(report.resolvedSamples).toBe(6);
    expect(report.unknownOutcomeSamples).toBe(1);
    expect(report.buckets.find((b) => b.bucket === 'high')?.resolvedSamples).toBe(3);
    expect(report.buckets.find((b) => b.bucket === 'low')?.successRate).toBeCloseTo(0.67, 2);
    expect(report.issues.join(' ')).toContain('High-confidence recommendations are underperforming');
    expect(report.issues.join(' ')).toContain('Low-confidence recommendations succeed too often');
    expect(['warn', 'fail']).toContain(report.status);
  });

  it('returns pass for well-calibrated outcomes', () => {
    const report = buildRecommendationConfidenceCalibrationReport([
      outcome({ predictedScore: 0.88, predictedBand: 'high', outcome: 'success' }),
      outcome({ predictedScore: 0.84, predictedBand: 'high', outcome: 'success' }),
      outcome({ predictedScore: 0.58, predictedBand: 'medium', outcome: 'success' }),
      outcome({ predictedScore: 0.52, predictedBand: 'medium', outcome: 'failure' }),
      outcome({ predictedScore: 0.2, predictedBand: 'low', outcome: 'failure' }),
      outcome({ predictedScore: 0.28, predictedBand: 'low', outcome: 'failure' }),
    ], { minResolvedForChecks: 5 });

    expect(report.status).toBe('pass');
    expect(report.brierScore).not.toBeNull();
    expect(report.issues).toHaveLength(0);
  });
});
