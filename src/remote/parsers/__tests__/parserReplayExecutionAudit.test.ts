import type { ParserReplayBatchPlan } from '@/remote/parsers/parserReplayBatches';
import { buildParserReplayExecutionAuditReport } from '@/remote/parsers/parserReplayExecutionAudit';

function planned(buckets: ParserReplayBatchPlan['batches']): ParserReplayBatchPlan {
  return {
    status: buckets.length > 0 ? 'ready' : 'observe',
    batches: buckets,
    notes: [],
  };
}

describe('remote/parsers/parserReplayExecutionAudit', () => {
  it('summarizes replay coverage and patch acceptance', () => {
    const report = buildParserReplayExecutionAuditReport([
      {
        timestamp: 1,
        planned: planned([
          { bucket: 'hot_errors', priority: 100, title: 'A', recommendedSampleSize: 20, rationale: 'x' },
          { bucket: 'review_gap', priority: 80, title: 'B', recommendedSampleSize: 10, rationale: 'x' },
        ]),
        executedBuckets: [
          { bucket: 'hot_errors', sampled: 18, acceptedPatches: 5, rejectedPatches: 1 },
          { bucket: 'review_gap', sampled: 10, acceptedPatches: 1, rejectedPatches: 2 },
        ],
      },
    ]);

    expect(report.status).toBe('pass');
    expect(report.coveragePct).toBe(100);
    expect(report.patchAcceptanceRatePct).toBe(66.7);
    expect(report.byBucket.hot_errors.executed).toBe(1);
  });

  it('warns/fails on low execution coverage', () => {
    const report = buildParserReplayExecutionAuditReport([
      {
        timestamp: 1,
        planned: planned([
          { bucket: 'hot_errors', priority: 100, title: 'A', recommendedSampleSize: 20, rationale: 'x' },
          { bucket: 'review_gap', priority: 80, title: 'B', recommendedSampleSize: 10, rationale: 'x' },
          { bucket: 'adaptation_candidates', priority: 70, title: 'C', recommendedSampleSize: 10, rationale: 'x' },
        ]),
        executedBuckets: [{ bucket: 'hot_errors', sampled: 5, acceptedPatches: 0, rejectedPatches: 3 }],
      },
    ], { coverageWarnPct: 70, coverageFailPct: 40 });

    expect(report.coveragePct).toBe(33.3);
    expect(report.status).toBe('fail');
    expect(report.issues.join(' ')).toContain('Replay execution coverage is low');
  });
});

