import type { MilestoneDefinition } from '@/db/schema';
import {
  buildIssuerMilestoneCoverageReport,
  normalizeIssuerKey,
} from '@/milestone/issuerCoverage';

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

describe('milestone/issuerCoverage', () => {
  it('normalizes issuer aliases to canonical keys', () => {
    expect(normalizeIssuerKey('HDFC Bank')).toBe('hdfc');
    expect(normalizeIssuerKey('State Bank of India')).toBe('sbi');
    expect(normalizeIssuerKey('American Express')).toBe('amex');
  });

  it('builds issuer coverage and detects missing issuer milestone mappings', () => {
    const report = buildIssuerMilestoneCoverageReport(
      [
        { cardDbId: 101, issuer: 'HDFC Bank' },
        { cardDbId: 102, issuer: 'ICICI Bank' },
        { cardDbId: 103, issuer: 'Axis Bank' },
      ],
      [
        def({ id: 1, cardId: 101, description: 'Annual fee waiver on spend 2L' }),
        def({ id: 2, cardId: 101, bonusType: 'lounge', description: 'Lounge access milestone' }),
        def({ id: 3, cardId: 102, bonusType: 'points', description: 'Bonus points milestone' }),
      ]
    );

    expect(report.totalIssuers).toBe(3);
    expect(report.issuersWithMilestones).toBe(2);
    expect(report.coveragePct).toBeCloseTo(66.67, 1);
    expect(report.missingIssuerKeys).toContain('axis');
    const hdfc = report.byIssuer.find((row) => row.issuerKey === 'hdfc');
    expect(hdfc?.milestoneCount).toBe(2);
    expect(hdfc?.byBucket.fee_waiver).toBe(1);
  });
});
