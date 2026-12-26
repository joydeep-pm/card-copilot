import { buildMilestoneForecastBacktestReport } from '@/milestone/forecastBacktest';
import type { MilestoneForecastBacktestSample } from '@/milestone/forecastBacktest';

function sample(input?: {
  forecast?: Partial<MilestoneForecastBacktestSample['forecast']>;
  actualFinalValue?: number;
  achieved?: boolean;
  forecastedAt?: string | Date;
  actualCompletedAt?: string | Date | null;
}): MilestoneForecastBacktestSample {
  const forecast = input?.forecast ?? {};
  return {
    forecastedAt: input?.forecastedAt ?? '2026-02-24T00:00:00.000Z',
    actualFinalValue: input?.actualFinalValue ?? 100000,
    achieved: input?.achieved ?? true,
    actualCompletedAt: input?.actualCompletedAt,
    forecast: {
      milestoneId: 1,
      userCardId: 101,
      thresholdValue: 100000,
      projectedFinalValue: 100000,
      projectedGap: 0,
      completionProbability: 0.9,
      riskLevel: 'on_track',
      ...forecast,
    },
  };
}

describe('milestone/forecastBacktest', () => {
  it('builds calibration/backtest summary with risk breakdown', () => {
    const report = buildMilestoneForecastBacktestReport([
      sample({
        forecast: { milestoneId: 1, riskLevel: 'on_track', completionProbability: 0.95, projectedGap: 0, projectedFinalValue: 105000 },
        achieved: true,
        actualFinalValue: 105000,
      }),
      sample({
        forecast: {
          milestoneId: 2, userCardId: 202, riskLevel: 'watch', completionProbability: 0.65, projectedGap: 8000, thresholdValue: 100000, projectedFinalValue: 92000,
        },
        achieved: false,
        actualFinalValue: 88000,
      }),
      sample({
        forecast: {
          milestoneId: 3, userCardId: 303, riskLevel: 'at_risk', completionProbability: 0.3, projectedGap: 25000, thresholdValue: 100000, projectedFinalValue: 75000,
        },
        achieved: false,
        actualFinalValue: 60000,
      }),
      sample({
        forecast: {
          milestoneId: 4, userCardId: 404, riskLevel: 'at_risk', completionProbability: 0.25, projectedGap: 40000, thresholdValue: 100000, projectedFinalValue: 60000,
        },
        achieved: true,
        actualFinalValue: 102000,
      }),
    ]);

    expect(report.totalSamples).toBe(4);
    expect(report.achievedCount).toBe(2);
    expect(report.countsByRisk.at_risk).toBe(2);
    expect(report.achievedByRisk.on_track).toBe(1);
    expect(report.avgProbabilityByRisk.on_track).toBeCloseTo(0.95, 2);
    expect(report.actualHitRateByRisk.at_risk).toBeCloseTo(0.5, 2);
    expect(report.worstGapSamples[0].milestoneId).toBe(4);
    expect(report.brierScore).toBeGreaterThan(0);
  });

  it('flags gap/probability issues for poor forecasts', () => {
    const badSamples = Array.from({ length: 4 }, (_, idx) =>
      sample({
        forecast: {
          milestoneId: idx + 1,
          userCardId: 500 + idx,
          riskLevel: 'at_risk',
          completionProbability: 0.15,
          projectedGap: 5000,
          thresholdValue: 100000,
          projectedFinalValue: 95000,
        },
        achieved: true,
        actualFinalValue: 100000,
      })
    );

    const report = buildMilestoneForecastBacktestReport(badSamples);
    expect(report.issues.map((i) => i.key)).toEqual(
      expect.arrayContaining(['probability_miscalibration', 'at_risk_false_alarm'])
    );
    expect(report.status).not.toBe('pass');
  });
});
