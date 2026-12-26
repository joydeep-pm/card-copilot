import { isRuleExcludedByConditions } from '@/recommendation/ruleConditions';

describe('isRuleExcludedByConditions', () => {
  const baseContext = {
    merchantCategory: 'dining',
    channel: 'online',
    amount: 1500,
    merchantMcc: '5812',
    merchantKey: 'swiggy',
  };

  it('supports legacy array exclusions', () => {
    expect(isRuleExcludedByConditions(['online'], baseContext)).toBe(true);
    expect(isRuleExcludedByConditions(['fuel'], baseContext)).toBe(false);
  });

  it('supports MCC and merchant key exclusions', () => {
    expect(isRuleExcludedByConditions({ mccs: ['5812'] }, baseContext)).toBe(true);
    expect(isRuleExcludedByConditions({ merchantKeys: ['swiggy'] }, baseContext)).toBe(true);
  });

  it('supports nested anyOf/allOf/not conditions', () => {
    expect(
      isRuleExcludedByConditions(
        {
          anyOf: [
            { categories: ['groceries'] },
            { allOf: [{ channels: ['online'] }, { mccs: ['5812'] }] },
          ],
        },
        baseContext
      )
    ).toBe(true);

    expect(
      isRuleExcludedByConditions(
        {
          allOf: [{ channels: ['online'] }, { not: { categories: ['fuel'] } }],
        },
        baseContext
      )
    ).toBe(true);
  });

  it('supports amount bounds', () => {
    expect(isRuleExcludedByConditions({ minAmount: 1000 }, baseContext)).toBe(true);
    expect(isRuleExcludedByConditions({ maxAmount: 1000 }, baseContext)).toBe(false);
  });
});

