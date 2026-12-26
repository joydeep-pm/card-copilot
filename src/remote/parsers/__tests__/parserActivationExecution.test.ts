import type { ParserAdaptationActivationPlan } from '@/remote/parsers/parserAdaptationActivation';
import type { RuleVerificationApplyLoopGateReport } from '@/remote/parsers/ruleVerificationApplyLoopGate';
import {
  executeParserActivations,
  buildActivationExecutionAuditSummary,
} from '@/remote/parsers/parserActivationExecution';

function makePlan(
  overrides: Partial<ParserAdaptationActivationPlan> = {},
): ParserAdaptationActivationPlan {
  return {
    status: 'ready',
    activations: [
      {
        planItemId: 'gmail|swiggy|transaction|parser_pattern_review',
        candidateKey: 'swiggy:gmail:transaction',
        action: 'parser_pattern_review',
        priority: 'high',
        confidence: 0.78,
        queue: 'immediate',
        reason: 'high-priority and sufficiently confident',
      },
      {
        planItemId: 'sms|zomato|transaction|merchant_alias_expansion',
        candidateKey: 'zomato:sms:transaction',
        action: 'merchant_alias_expansion',
        priority: 'medium',
        confidence: 0.55,
        queue: 'review',
        reason: 'requires human review before applying',
      },
      {
        planItemId: 'gmail|flipkart|promo|channel_normalization_review',
        candidateKey: 'flipkart:gmail:promo',
        action: 'channel_normalization_review',
        priority: 'low',
        confidence: 0.48,
        queue: 'observe',
        reason: 'monitor after lightweight activation',
      },
    ],
    deferred: [],
    notes: [],
    ...overrides,
  };
}

function makeGate(
  overrides: Partial<RuleVerificationApplyLoopGateReport> = {},
): RuleVerificationApplyLoopGateReport {
  return {
    generatedAt: '2026-02-28T00:00:00.000Z',
    status: 'pass',
    decision: 'advance',
    checks: { inboxSummary: 'pass', activationPlan: 'pass' },
    issues: [],
    recommendedActions: [],
    ...overrides,
  };
}

const NOW = new Date('2026-02-28T12:00:00.000Z');

describe('remote/parsers/parserActivationExecution', () => {
  describe('success path — gate advance', () => {
    it('applies immediate items and defers review/observe items', () => {
      const result = executeParserActivations({
        activationPlan: makePlan(),
        applyLoopGate: makeGate({ decision: 'advance' }),
        now: NOW,
      });

      expect(result.gateDecision).toBe('advance');
      expect(result.items).toHaveLength(3);

      const immediate = result.items.find((i) => i.queue === 'immediate');
      expect(immediate?.outcome).toBe('applied');

      const review = result.items.find((i) => i.queue === 'review');
      expect(review?.outcome).toBe('deferred');

      const observe = result.items.find((i) => i.queue === 'observe');
      expect(observe?.outcome).toBe('deferred');

      expect(result.audit.attempted).toBe(3);
      expect(result.audit.applied).toBe(1);
      expect(result.audit.deferred).toBe(2);
      expect(result.audit.rejected).toBe(0);
    });
  });

  describe('safety-block path — gate hold', () => {
    it('rejects immediate and review items when gate is hold', () => {
      const result = executeParserActivations({
        activationPlan: makePlan(),
        applyLoopGate: makeGate({ decision: 'hold', status: 'fail' }),
        now: NOW,
      });

      expect(result.gateDecision).toBe('hold');

      const immediate = result.items.find((i) => i.queue === 'immediate');
      expect(immediate?.outcome).toBe('rejected');
      expect(immediate?.reason).toMatch(/hold/i);

      const review = result.items.find((i) => i.queue === 'review');
      expect(review?.outcome).toBe('rejected');

      const observe = result.items.find((i) => i.queue === 'observe');
      expect(observe?.outcome).toBe('deferred');

      expect(result.audit.rejected).toBe(2);
      expect(result.audit.applied).toBe(0);
    });

    it('downgrades immediate to deferred when gate is review_first', () => {
      const result = executeParserActivations({
        activationPlan: makePlan(),
        applyLoopGate: makeGate({ decision: 'review_first', status: 'warn' }),
        now: NOW,
      });

      const immediate = result.items.find((i) => i.queue === 'immediate');
      expect(immediate?.outcome).toBe('deferred');
      expect(immediate?.reason).toMatch(/review first/i);

      expect(result.audit.applied).toBe(0);
      expect(result.audit.deferred).toBe(3);
    });

    it('rejects items with very low confidence', () => {
      const plan = makePlan({
        activations: [
          {
            planItemId: 'low-conf',
            candidateKey: 'low:sms:transaction',
            action: 'parser_pattern_review',
            priority: 'high',
            confidence: 0.3,
            queue: 'immediate',
            reason: 'test',
          },
        ],
      });
      const result = executeParserActivations({
        activationPlan: plan,
        applyLoopGate: makeGate({ decision: 'advance' }),
        now: NOW,
      });

      expect(result.items[0].outcome).toBe('rejected');
      expect(result.items[0].reason).toMatch(/confidence too low/i);
    });
  });

  describe('empty-input path', () => {
    it('returns empty result when activation plan is null', () => {
      const result = executeParserActivations({
        activationPlan: null,
        applyLoopGate: makeGate(),
        now: NOW,
      });

      expect(result.items).toHaveLength(0);
      expect(result.audit.attempted).toBe(0);
      expect(result.audit.applied).toBe(0);
      expect(result.gateDecision).toBe('advance');
    });

    it('returns empty result when activation plan has no activations', () => {
      const result = executeParserActivations({
        activationPlan: makePlan({ activations: [] }),
        applyLoopGate: makeGate(),
        now: NOW,
      });

      expect(result.items).toHaveLength(0);
      expect(result.audit.attempted).toBe(0);
    });

    it('returns missing gate decision when gate is null', () => {
      const result = executeParserActivations({
        activationPlan: null,
        applyLoopGate: null,
        now: NOW,
      });

      expect(result.gateDecision).toBe('missing');
    });
  });

  describe('buildActivationExecutionAuditSummary', () => {
    it('counts outcomes and collects unique reasons', () => {
      const audit = buildActivationExecutionAuditSummary([
        { planItemId: 'a', candidateKey: 'a', action: 'x', queue: 'immediate', outcome: 'applied', reason: 'Ready' },
        { planItemId: 'b', candidateKey: 'b', action: 'y', queue: 'review', outcome: 'deferred', reason: 'Review needed' },
        { planItemId: 'c', candidateKey: 'c', action: 'z', queue: 'immediate', outcome: 'rejected', reason: 'Hold' },
        { planItemId: 'd', candidateKey: 'd', action: 'w', queue: 'review', outcome: 'deferred', reason: 'Review needed' },
      ]);

      expect(audit.attempted).toBe(4);
      expect(audit.applied).toBe(1);
      expect(audit.deferred).toBe(2);
      expect(audit.rejected).toBe(1);
      expect(audit.reasons).toEqual(['Ready', 'Review needed', 'Hold']);
    });
  });
});
