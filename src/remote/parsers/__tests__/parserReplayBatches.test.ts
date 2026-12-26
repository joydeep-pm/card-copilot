import type { ParserPipelineQualityReport } from '@/remote/parsers/parserPipelineQuality';
import { buildParserReplayBatchPlan } from '@/remote/parsers/parserReplayBatches';

function report(overrides: Partial<ParserPipelineQualityReport> = {}): ParserPipelineQualityReport {
  return {
    totalEvents: 50,
    sources: { gmail: { total: 50, parsed: 40, ambiguous: 5, failed: 5 } },
    statuses: { parsed: 40, ambiguous: 5, failed: 5 },
    review: {
      reviewedEvents: 10,
      reviewCoveragePct: 20,
      accepted: 6,
      edited: 3,
      rejected: 1,
      rejectionRatePct: 10,
    },
    errorFingerprints: [{ fingerprint: 'amount_missing', count: 22 }],
    topAdaptationCandidates: [
      {
        key: 'swiggy:gmail:transaction',
        merchantLabel: 'Swiggy',
        source: 'gmail',
        eventKind: 'transaction',
        suggestedWorkflowAction: 'review_rule',
        score: 97,
      },
      {
        key: 'zepto:sms:transaction',
        merchantLabel: 'Zepto',
        source: 'sms',
        eventKind: 'transaction',
        suggestedWorkflowAction: 'improve_parser',
        score: 88,
      },
    ],
    metrics: { parseSuccessPct: 80, ambiguityRatePct: 10, failureRatePct: 10 },
    issues: [],
    status: 'warn',
    ...overrides,
  };
}

describe('remote/parsers/parserReplayBatches', () => {
  it('builds prioritized replay batches from parser quality signals', () => {
    const plan = buildParserReplayBatchPlan(report());

    expect(plan.status).toBe('ready');
    expect(plan.batches.map((b) => b.bucket)).toEqual([
      'hot_errors',
      'review_gap',
      'adaptation_candidates',
    ]);
    expect(plan.batches[0].recommendedSampleSize).toBe(22);
    expect(plan.batches[1].recommendedSampleSize).toBe(10);
    expect(plan.batches[2].recommendedSampleSize).toBe(10);
    expect(plan.notes).toHaveLength(0);
  });

  it('returns observe status when no replay signals are present', () => {
    const plan = buildParserReplayBatchPlan(
      report({
        totalEvents: 4,
        review: {
          reviewedEvents: 3,
          reviewCoveragePct: 75,
          accepted: 3,
          edited: 0,
          rejected: 0,
          rejectionRatePct: 0,
        },
        errorFingerprints: [],
        topAdaptationCandidates: [],
      })
    );

    expect(plan.status).toBe('observe');
    expect(plan.batches).toHaveLength(0);
    expect(plan.notes[0]).toMatch(/No replay batches required/i);
  });
});
