import { buildParserPipelineQualityTrendReport } from '@/remote/parsers/parserPipelineQualityTrend';
import type { ParserPipelineQualityReport } from '@/remote/parsers/parserPipelineQuality';

function mkReport(overrides: Partial<ParserPipelineQualityReport>): ParserPipelineQualityReport {
  return {
    totalEvents: 100,
    sources: {},
    statuses: { parsed: 80, ambiguous: 10, failed: 10 },
    review: {
      reviewedEvents: 40,
      reviewCoveragePct: 40,
      accepted: 20,
      edited: 10,
      rejected: 10,
      rejectionRatePct: 25,
    },
    errorFingerprints: [],
    topAdaptationCandidates: [],
    metrics: { parseSuccessPct: 80, ambiguityRatePct: 10, failureRatePct: 10 },
    issues: [],
    status: 'pass',
    ...overrides,
  };
}

describe('parserPipelineQualityTrend', () => {
  it('computes deltas and flags regressions', () => {
    const baseline = mkReport({
      metrics: { parseSuccessPct: 85, ambiguityRatePct: 8, failureRatePct: 7 },
      review: { reviewedEvents: 50, reviewCoveragePct: 50, accepted: 35, edited: 10, rejected: 5, rejectionRatePct: 10 },
      status: 'pass',
    });
    const latest = mkReport({
      metrics: { parseSuccessPct: 70, ambiguityRatePct: 20, failureRatePct: 20 },
      review: { reviewedEvents: 25, reviewCoveragePct: 25, accepted: 10, edited: 5, rejected: 10, rejectionRatePct: 40 },
      status: 'warn',
    });

    const trend = buildParserPipelineQualityTrendReport([
      { timestamp: 1, report: baseline },
      { timestamp: 2, report: latest },
    ]);

    expect(trend.deltas).toMatchObject({ failureRatePct: 13, ambiguityRatePct: 12, reviewCoveragePct: -25, rejectionRatePct: 30 });
    expect(trend.status).toBe('fail');
    expect(trend.issues.map((x) => x.key)).toEqual(
      expect.arrayContaining(['failure_rate_regression', 'ambiguity_rate_regression', 'review_coverage_drop', 'rejection_rate_spike'])
    );
  });

  it('handles insufficient snapshot history', () => {
    const trend = buildParserPipelineQualityTrendReport([{ timestamp: 1, report: mkReport({ status: 'warn' }) }]);
    expect(trend.deltas).toBeNull();
    expect(trend.status).toBe('warn');
    expect(trend.snapshots).toBe(1);
  });
});
