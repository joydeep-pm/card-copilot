import { buildPostTransactionFeedbackOpsHealthReport } from '@/hooks/postTransactionFeedbackOpsHealth';
import type { PostTransactionFeedbackDecision } from '@/hooks/postTransactionFeedbackPolicy';

function snap(reason: PostTransactionFeedbackDecision['reason'], overrides?: Partial<PostTransactionFeedbackDecision>) {
  return {
    observedAt: new Date().toISOString(),
    decision: {
      shouldShow: reason === 'show',
      reason,
      estimatedUplift: reason === 'show' ? 120 : 0,
      policyVersion: 'ico19-feedback-policy-v2',
      ...overrides,
    },
  };
}

describe('hooks/postTransactionFeedbackOpsHealth', () => {
  it('passes for healthy sample and stable policy version', () => {
    const report = buildPostTransactionFeedbackOpsHealthReport([
      snap('show'), snap('show'), snap('cooldown_active'), snap('show'), snap('low_estimated_uplift'),
      snap('show'), snap('stale_event'), snap('show'), snap('cooldown_active'), snap('show'),
      snap('show'), snap('show'), snap('show'), snap('low_estimated_uplift'), snap('show'),
      snap('show'), snap('cooldown_active'), snap('show'), snap('show'), snap('show'),
    ]);
    expect(report.status).toBe('pass');
    expect(report.showRate).toBeGreaterThan(0.5);
  });

  it('fails when missing inputs dominate', () => {
    const report = buildPostTransactionFeedbackOpsHealthReport([
      snap('missing_context'), snap('missing_recommendation'), snap('missing_context'), snap('missing_recommendation'), snap('missing_context'),
      snap('show'),
    ], { minSamples: 1, missingInputFailAbove: 0.5 });
    expect(report.status).toBe('fail');
    expect(report.recommendedActions.join(' ')).toContain('context derivation');
  });
});
