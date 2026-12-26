import { resolveConditionalRuleOverride } from '@/recommendation/ruleExpressions';

describe('recommendation/ruleExpressions', () => {
  it('matches conditional rate branch with nested conditions', () => {
    const override = resolveConditionalRuleOverride(
      {
        conditionalRates: [
          {
            when: {
              allOf: [
                { channels: ['online'] },
                { mccs: ['5812'] },
              ],
              minAmount: 1000,
            },
            rate: 0.08,
            capType: 'transaction',
            capAmount: 2000,
          },
        ],
      },
      {
        merchantCategory: 'dining',
        channel: 'online',
        amount: 1200,
        merchantMcc: '5812',
        merchantKey: 'swiggy',
      }
    );

    expect(override).toMatchObject({
      matched: true,
      rate: 0.08,
      capType: 'transaction',
      capAmount: 2000,
    });
  });

  it('returns null when no branch matches', () => {
    const override = resolveConditionalRuleOverride(
      {
        conditionalRates: [
          {
            when: { channels: ['offline'], minAmount: 2000 },
            rate: 0.05,
          },
        ],
      },
      {
        merchantCategory: 'dining',
        channel: 'online',
        amount: 1000,
      }
    );

    expect(override).toBeNull();
  });
});
