import { buildMilestoneForecastBacktestTrendReport } from '@/milestone/forecastBacktestTrend';
import type { MilestoneForecastBacktestReport } from '@/milestone/forecastBacktest';

function mkReport(overrides: Partial<MilestoneForecastBacktestReport>): MilestoneForecastBacktestReport {
  return {
    generatedAt: new Date().toISOString(),
    totalSamples: 10,
    achievedCount: 5,
    hitRatePct: 50,
    meanAbsoluteGapError: 5000,
    meanSignedGapError: 0,
    brierScore: 0.12,
    countsByRisk: { on_track: 2, watch: 3, at_risk: 4, expired: 1 },
    achievedByRisk: { on_track: 2, watch: 2, at_risk: 1, expired: 0 },
    avgProbabilityByRisk: { on_track: 0.9, watch: 0.6, at_risk: 0.4, expired: 0.1 },
    actualHitRateByRisk: { on_track: 1, watch: 0.67, at_risk: 0.25, expired: 0 },
    worstGapSamples: [],
    issues: [],
    status: 'pass',
    ...overrides,
  };
}

describe('milestone/forecastBacktestTrend', () => {
  it('flags MAE and Brier regressions', () => {
    const trend = buildMilestoneForecastBacktestTrendReport([
      { timestamp: 1, report: mkReport({ meanAbsoluteGapError: 4000, brierScore: 0.08 }) },
      { timestamp: 2, report: mkReport({ meanAbsoluteGapError: 24000, brierScore: 0.24 }) },
    ]);

    expect(trend.status).toBe('fail');
    expect(trend.issues.map((x) => x.key)).toEqual(expect.arrayContaining(['gap_error_regression', 'brier_regression']));
  });

  it('returns pass for empty snapshots', () => {
    const trend = buildMilestoneForecastBacktestTrendReport([]);
    expect(trend.status).toBe('pass');
    expect(trend.snapshots).toBe(0);
  });
});

