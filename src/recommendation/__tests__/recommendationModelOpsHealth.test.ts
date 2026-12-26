import { buildRecommendationModelOpsHealthReport } from '@/recommendation/recommendationModelOpsHealth';
import type { RecommendationConfidenceCalibrationReport } from '@/recommendation/confidenceCalibration';
import type { RuleVersionRegistryReport } from '@/recommendation/ruleVersionRegistry';

function confidence(overrides?: Partial<RecommendationConfidenceCalibrationReport>): RecommendationConfidenceCalibrationReport {
  return {
    samples: 12,
    resolvedSamples: 10,
    unknownOutcomeSamples: 2,
    overallSuccessRate: 0.7,
    averagePredictedScore: 0.68,
    averageCalibrationGap: 0.08,
    brierScore: 0.14,
    buckets: [],
    status: 'pass',
    issues: [],
    ...overrides,
  };
}

function registry(overrides?: Partial<RuleVersionRegistryReport>): RuleVersionRegistryReport {
  return {
    snapshots: 3,
    latestTimestamp: 3,
    baselineTimestamp: 1,
    totals: { cardsTracked: 3, added: 0, removed: 0, updated: 1, unchanged: 2 },
    changedCards: [{ cardId: 1, beforeFingerprint: 'a', afterFingerprint: 'b', beforeRuleCount: 2, afterRuleCount: 3, changeType: 'updated' }],
    ...overrides,
  };
}

describe('recommendation/recommendationModelOpsHealth', () => {
  it('promotes when confidence and rule registry are healthy', () => {
    const report = buildRecommendationModelOpsHealthReport({
      confidenceCalibration: confidence(),
      ruleVersionRegistry: registry(),
    });
    expect(report.status).toBe('pass');
    expect(report.decision).toBe('promote');
  });

  it('holds when calibration is poor or drift is high', () => {
    const report = buildRecommendationModelOpsHealthReport({
      confidenceCalibration: confidence({ status: 'fail', issues: ['Confidence calibration Brier score is poor (0.7).'] }),
      ruleVersionRegistry: registry({
        changedCards: Array.from({ length: 25 }, (_, i) => ({
          cardId: i + 1,
          beforeFingerprint: 'a',
          afterFingerprint: 'b',
          beforeRuleCount: 1,
          afterRuleCount: 2,
          changeType: 'updated' as const,
        })),
      }),
    });
    expect(report.decision).toBe('hold');
    expect(report.status).toBe('fail');
  });
});

