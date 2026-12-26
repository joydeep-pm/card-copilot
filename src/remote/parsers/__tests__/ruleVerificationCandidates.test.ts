import { buildRuleVerificationCandidates } from '@/remote/parsers/ruleVerificationCandidates';

describe('buildRuleVerificationCandidates', () => {
  it('groups reviewed events into merchant/source/eventKind candidates', () => {
    const candidates = buildRuleVerificationCandidates([
      {
        id: 1,
        source: 'gmail',
        parseStatus: 'ambiguous',
        merchantLabel: 'Swiggy',
        merchantKey: 'swiggy',
        metadata: {
          normalized: { eventKind: 'transaction' },
          reviewHistory: [
            { at: '2026-02-23T10:00:00Z', action: 'edit', merchantLabel: 'Swiggy', channel: 'online', notes: 'fixed merchant' },
            { at: '2026-02-23T10:05:00Z', action: 'accept', merchantLabel: 'Swiggy', channel: 'online' },
          ],
        },
      },
      {
        id: 2,
        source: 'gmail',
        parseStatus: 'failed',
        merchantLabel: 'Swiggy',
        merchantKey: 'swiggy',
        metadata: {
          normalized: { eventKind: 'transaction' },
          reviewHistory: [{ at: '2026-02-23T11:00:00Z', action: 'reject', notes: 'not a transaction' }],
        },
      },
    ]);

    expect(candidates).toHaveLength(1);
    expect(candidates[0].key).toBe('gmail:swiggy:transaction');
    expect(candidates[0].totalReviewed).toBe(3);
    expect(candidates[0].edited).toBe(1);
    expect(candidates[0].accepted).toBe(1);
    expect(candidates[0].rejected).toBe(1);
    expect(candidates[0].candidateChannels).toContain('online');
    expect(candidates[0].notes).toContain('fixed merchant');
  });

  it('ignores events without valid review history', () => {
    const candidates = buildRuleVerificationCandidates([
      {
        id: 1,
        source: 'sms',
        parseStatus: 'ambiguous',
        merchantLabel: 'Unknown',
        metadata: { reviewHistory: [{ action: 'noop' }] },
      },
    ]);

    expect(candidates).toHaveLength(0);
  });
});

