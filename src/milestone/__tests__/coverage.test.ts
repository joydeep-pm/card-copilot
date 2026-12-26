import type { MilestoneDefinition } from '@/db/schema';
import {
  buildMilestoneCoverageReport,
  classifyMilestoneBenefit,
} from '@/milestone/coverage';

function def(overrides: Partial<MilestoneDefinition>): MilestoneDefinition {
  return {
    id: 1,
    cardId: 10,
    type: 'spend_threshold',
    threshold: 100000,
    bonusType: 'cashback',
    bonusValue: 1000,
    period: 'quarterly',
    description: 'Spend 1L this quarter for cashback',
    retired: false,
    ...overrides,
  };
}

describe('milestone coverage classification', () => {
  it('classifies common milestone buckets', () => {
    expect(classifyMilestoneBenefit(def({ description: 'Annual fee waiver on spend ₹2L', bonusType: 'cashback' }))).toBe(
      'fee_waiver'
    );
    expect(classifyMilestoneBenefit(def({ description: 'Unlimited airport lounge access', bonusType: 'lounge' }))).toBe(
      'lounge'
    );
    expect(classifyMilestoneBenefit(def({ description: 'PVR movie BOGO voucher', bonusType: 'voucher' }))).toBe(
      'movie'
    );
    expect(classifyMilestoneBenefit(def({ type: 'transaction_count', bonusType: 'points', description: '10 txns for bonus points' }))).toBe(
      'transaction_count'
    );
  });

  it('builds coverage report with unknown bucket tracking', () => {
    const report = buildMilestoneCoverageReport([
      def({ id: 1, description: 'Annual fee waiver after spend 2L' }),
      def({ id: 2, bonusType: 'points', description: 'Quarterly bonus points' }),
      def({ id: 3, bonusType: 'mystery', description: 'Special seasonal perk' }),
    ]);

    expect(report.total).toBe(3);
    expect(report.byBucket.fee_waiver).toBe(1);
    expect(report.byBucket.points_bonus).toBe(1);
    expect(report.byBucket.other).toBe(1);
    expect(report.unknownLikeMilestoneIds).toContain(3);
    expect(report.byPeriod.quarterly).toBe(3);
  });
});

