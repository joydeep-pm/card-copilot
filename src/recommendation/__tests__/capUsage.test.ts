import { buildCapUsageByUserCardId } from '../capUsage';
import type { TransactionLog } from '@/db/operations/transactions';

function tx(overrides: Partial<TransactionLog>): TransactionLog {
  return {
    id: 'tx-1',
    userId: 1,
    merchantId: null,
    merchantName: 'Swiggy',
    merchantCategory: 'dining',
    channel: 'online',
    amount: 1000,
    recommendedUserCardId: 1,
    recommendedCardName: 'Card',
    expectedRewardValue: 50,
    expectedRewardRate: 0.05,
    loggedAt: Date.now(),
    ...overrides,
  };
}

describe('buildCapUsageByUserCardId', () => {
  it('aggregates monthly, quarterly, and annual usage per recommended card', () => {
    const now = new Date('2026-08-15T12:00:00.000Z');
    const transactions: TransactionLog[] = [
      tx({ id: 'a', recommendedUserCardId: 1, amount: 500, loggedAt: new Date('2026-08-10T00:00:00.000Z').getTime() }),
      tx({ id: 'b', recommendedUserCardId: 1, amount: 700, loggedAt: new Date('2026-07-02T00:00:00.000Z').getTime() }),
      tx({ id: 'c', recommendedUserCardId: 1, amount: 900, loggedAt: new Date('2026-02-10T00:00:00.000Z').getTime() }),
      tx({ id: 'd', recommendedUserCardId: 2, amount: 300, loggedAt: new Date('2026-08-13T00:00:00.000Z').getTime() }),
      tx({ id: 'e', recommendedUserCardId: null, amount: 200, loggedAt: new Date('2026-08-13T00:00:00.000Z').getTime() }),
    ];

    const usage = buildCapUsageByUserCardId(transactions, now);

    expect(usage[1]).toMatchObject({
      monthly: 500,
      quarterly: 1200,
      annual: 2100,
    });
    expect(usage[2]).toMatchObject({
      monthly: 300,
      quarterly: 300,
      annual: 300,
    });
    expect(usage[3]).toBeUndefined();
  });
});

describe('actual card and eligible spend', () => {
  const now = new Date('2026-08-15T12:00:00.000Z');
  const loggedAt = new Date('2026-08-10T00:00:00.000Z').getTime();

  it('counts spend on the card used; legacy entries fall back to the recommended card', () => {
    const usage = buildCapUsageByUserCardId([
      tx({ amount: 100, loggedAt, recommendedUserCardId: 1, usedUserCardId: 2 }),
      tx({ amount: 200, loggedAt, recommendedUserCardId: 1, usedUserCardId: null }),
      tx({ amount: 400, loggedAt, recommendedUserCardId: 1 }),
    ], now);
    expect(usage[2].monthly).toBe(100);
    expect(usage[1].monthly).toBe(400);
  });

  it('splits usage by category and merchant', () => {
    const usage = buildCapUsageByUserCardId([
      tx({ amount: 100, loggedAt, merchantName: 'Swiggy', merchantCategory: 'dining' }),
      tx({ amount: 900, loggedAt, merchantName: 'Croma', merchantCategory: 'electronics' }),
    ], now);
    expect(usage[1].monthly).toBe(1000);
    expect(usage[1].byCategory?.dining.monthly).toBe(100);
    expect(usage[1].byMerchant?.croma.monthly).toBe(900);
  });
});
