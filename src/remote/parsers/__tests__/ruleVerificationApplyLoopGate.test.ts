import { buildRuleVerificationApplyLoopGateReport } from '@/remote/parsers/ruleVerificationApplyLoopGate';
import type { RuleVerificationInboxSummary } from '@/remote/parsers/ruleVerificationInboxPlanner';
import type { ParserAdaptationActivationPlan } from '@/remote/parsers/parserAdaptationActivation';

function inbox(partial?: Partial<RuleVerificationInboxSummary>): RuleVerificationInboxSummary {
  return {
    generatedAt: new Date().toISOString(),
    totalCandidates: 3,
    queueCounts: { low: 1, medium: 1, high: 0 },
    topItems: [
      {
        candidateKey: 'c1', merchantKey: 'swiggy', merchantLabel: 'Swiggy', source: 'gmail', eventKind: 'txn',
        priority: 'medium', score: 1.8, totalReviewed: 5, disagreementRate: 0.2, editRate: 0.1, rejectionRate: 0.1,
        suggestedNextAction: 'monitor', notesPreview: [],
      },
    ],
    ...partial,
  };
}

function activation(partial?: Partial<ParserAdaptationActivationPlan>): ParserAdaptationActivationPlan {
  return {
    status: 'ready',
    activations: [
      {
        planItemId: 'p1', candidateKey: 'c1', action: 'merchant_alias_expansion', priority: 'high', confidence: 0.8,
        queue: 'immediate', reason: 'high-priority and sufficiently confident',
      },
    ],
    deferred: [],
    notes: [],
    ...partial,
  };
}

describe('remote/parsers/ruleVerificationApplyLoopGate', () => {
  it('passes when inbox and activation plan are healthy', () => {
    const report = buildRuleVerificationApplyLoopGateReport({ inboxSummary: inbox(), activationPlan: activation() });
    expect(report.status).toBe('pass');
    expect(report.decision).toBe('advance');
  });

  it('holds on low-confidence immediate activation', () => {
    const report = buildRuleVerificationApplyLoopGateReport({
      inboxSummary: inbox({ queueCounts: { low: 0, medium: 0, high: 1 } }),
      activationPlan: activation({ activations: [{ ...activation().activations[0], confidence: 0.4, queue: 'immediate' }] }),
    });
    expect(report.status).toBe('fail');
    expect(report.decision).toBe('hold');
  });
});
