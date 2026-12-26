import { buildActivationExecutionAuditReport } from '@/remote/parsers/parserActivationExecutionAudit';
import type { ParserActivationExecutionResult } from '@/remote/parsers/parserActivationExecution';

function run(
  overrides: Partial<ParserActivationExecutionResult> = {},
): ParserActivationExecutionResult {
  return {
    generatedAt: '2026-02-28T10:00:00.000Z',
    gateDecision: 'advance',
    items: [],
    audit: {
      attempted: 0,
      applied: 0,
      deferred: 0,
      rejected: 0,
      reasons: [],
    },
    ...overrides,
  };
}

describe('remote/parsers/parserActivationExecutionAudit', () => {
  it('aggregates apply/defer/reject totals across execution runs', () => {
    const report = buildActivationExecutionAuditReport([
      run({
        items: [
          {
            planItemId: 'a',
            candidateKey: 'a',
            action: 'parser_pattern_review',
            queue: 'immediate',
            outcome: 'applied',
            reason: 'Ready',
          },
          {
            planItemId: 'b',
            candidateKey: 'b',
            action: 'merchant_alias_expansion',
            queue: 'review',
            outcome: 'rejected',
            reason: 'Gate decision is hold — review activation blocked.',
          },
        ],
        audit: {
          attempted: 2,
          applied: 1,
          deferred: 0,
          rejected: 1,
          reasons: ['Ready', 'Gate decision is hold — review activation blocked.'],
        },
      }),
      run({
        items: [
          {
            planItemId: 'c',
            candidateKey: 'c',
            action: 'channel_normalization_review',
            queue: 'observe',
            outcome: 'deferred',
            reason: 'Observe-queue items deferred for monitoring.',
          },
        ],
        audit: {
          attempted: 1,
          applied: 0,
          deferred: 1,
          rejected: 0,
          reasons: ['Observe-queue items deferred for monitoring.'],
        },
      }),
    ]);

    expect(report.runs).toBe(2);
    expect(report.totalAttempted).toBe(3);
    expect(report.totalApplied).toBe(1);
    expect(report.totalDeferred).toBe(1);
    expect(report.totalRejected).toBe(1);
    expect(report.rejectionReasons['Gate decision is hold — review activation blocked.']).toBe(1);
    expect(report.applicationRatePct).toBe(33.3);
    expect(report.status).toBe('warn');
  });

  it('returns fail when application rate is below fail threshold', () => {
    const report = buildActivationExecutionAuditReport(
      [
        run({
          items: [
            {
              planItemId: 'a',
              candidateKey: 'a',
              action: 'parser_pattern_review',
              queue: 'immediate',
              outcome: 'rejected',
              reason: 'Gate decision is hold — immediate activation blocked.',
            },
          ],
          audit: {
            attempted: 1,
            applied: 0,
            deferred: 0,
            rejected: 1,
            reasons: ['Gate decision is hold — immediate activation blocked.'],
          },
        }),
      ],
      { applicationFailPct: 20, applicationWarnPct: 60 },
    );

    expect(report.applicationRatePct).toBe(0);
    expect(report.status).toBe('fail');
    expect(report.issues.some((issue) => issue.includes('low'))).toBe(true);
  });
});
