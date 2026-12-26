import { buildRuleVerificationInboxSummary } from '@/remote/parsers/ruleVerificationInboxPlanner';
import type { RuleVerificationCandidate } from '@/remote/parsers/ruleVerificationCandidates';

function makeCandidate(overrides: Partial<RuleVerificationCandidate>): RuleVerificationCandidate {
  return {
    key: 'gmail:swiggy:transaction',
    source: 'gmail',
    merchantKey: 'swiggy',
    merchantLabel: 'Swiggy',
    eventKind: 'transaction',
    totalReviewed: 10,
    accepted: 5,
    edited: 3,
    rejected: 2,
    lastReviewedAt: '2026-02-24T00:00:00.000Z',
    candidateMerchantAliases: ['Swiggy'],
    candidateChannels: ['online'],
    notes: ['fixed merchant'],
    ...overrides,
  };
}

describe('buildRuleVerificationInboxSummary', () => {
  it('prioritizes high-disagreement candidates and returns queue counts', () => {
    const summary = buildRuleVerificationInboxSummary(
      [
        makeCandidate({ key: 'gmail:zepto:transaction', merchantKey: 'zepto', merchantLabel: 'Zepto', totalReviewed: 12, edited: 6, rejected: 3, accepted: 3 }),
        makeCandidate({ key: 'sms:amazon:transaction', source: 'sms', merchantKey: 'amazon', merchantLabel: 'Amazon', totalReviewed: 3, edited: 0, rejected: 0, accepted: 3 }),
      ],
      { now: new Date('2026-02-24T12:00:00.000Z') }
    );

    expect(summary.generatedAt).toBe('2026-02-24T12:00:00.000Z');
    expect(summary.totalCandidates).toBe(2);
    expect(summary.queueCounts.high + summary.queueCounts.medium + summary.queueCounts.low).toBe(2);
    expect(summary.topItems[0].merchantLabel).toBe('Zepto');
    expect(summary.topItems[0].priority).toMatch(/high|medium/);
    expect(summary.topItems[0].suggestedNextAction).toBeTruthy();
  });

  it('flags unknown event kind candidates for event-kind mapping review', () => {
    const summary = buildRuleVerificationInboxSummary([
      makeCandidate({
        key: 'gmail:unknown:unknown',
        merchantKey: 'unknown',
        merchantLabel: 'Unknown merchant',
        eventKind: 'unknown',
        totalReviewed: 4,
        accepted: 1,
        edited: 1,
        rejected: 2,
      }),
    ]);

    expect(summary.topItems[0].suggestedNextAction).toBe('review_event_kind_mapping');
    expect(summary.topItems[0].rejectionRate).toBe(0.5);
  });
});

