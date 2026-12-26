import { buildMilestoneCoverageTrendReport } from '@/milestone/coverageTrend';
import type { MilestoneCoverageReport } from '@/milestone/coverage';

function mkReport(overrides: Partial<MilestoneCoverageReport>): MilestoneCoverageReport {
  return {
    total: 20,
    byBucket: {
      fee_waiver: 5,
      welcome_bonus: 2,
      cashback_bonus: 2,
      points_bonus: 2,
      voucher: 2,
      lounge: 2,
      movie: 1,
      golf: 1,
      transaction_count: 1,
      category_spend: 1,
      other: 1,
    },
    byPeriod: { monthly: 10, quarterly: 10 },
    byType: { spend: 20 },
    unknownLikeCount: 1,
    unknownLikeMilestoneIds: [101],
    ...overrides,
  };
}

describe('milestone/coverageTrend', () => {
  it('flags coverage drop and unknown bucket spike', () => {
    const trend = buildMilestoneCoverageTrendReport(
      [
        { timestamp: 1, report: mkReport({ total: 30, unknownLikeCount: 1, byBucket: { ...mkReport({}).byBucket, fee_waiver: 6 } }) },
        { timestamp: 2, report: mkReport({ total: 10, unknownLikeCount: 6, byBucket: { ...mkReport({}).byBucket, fee_waiver: 2 } }) },
      ],
      { coverageDropWarn: 5, unknownLikeWarnDeltaPct: 10 }
    );

    expect(trend.status).toBe('fail');
    expect(trend.issues.map((x) => x.key)).toEqual(
      expect.arrayContaining(['coverage_drop', 'unknown_bucket_spike', 'fee_waiver_coverage_drop'])
    );
  });

  it('returns pass for empty snapshots', () => {
    expect(buildMilestoneCoverageTrendReport([]).status).toBe('pass');
  });
});

