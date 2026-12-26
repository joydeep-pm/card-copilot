import type { RewardRule } from '@/db/schema';
import { buildRuleProvenanceDescriptor, buildRuleVersionFingerprint } from '@/recommendation/ruleMetadata';

function makeRule(overrides: Partial<RewardRule>): RewardRule {
  return {
    id: 1,
    cardId: 10,
    category: 'base',
    channels: ['any'],
    rewardType: 'cashback',
    rate: 0.01,
    pointValue: 1,
    capType: null,
    capAmount: null,
    exclusions: null,
    priority: 1,
    validFrom: null,
    validTill: null,
    createdAt: new Date('2026-02-24T00:00:00.000Z'),
    updatedAt: new Date('2026-02-24T00:00:00.000Z'),
    ...overrides,
  } as RewardRule;
}

describe('recommendation/ruleMetadata', () => {
  it('builds stable rule fingerprints for a card ruleset', () => {
    const rules = [
      makeRule({ id: 1, cardId: 99, category: 'base', rate: 0.01, priority: 1 }),
      makeRule({ id: 2, cardId: 99, category: 'dining', channels: ['online'], rate: 0.05, priority: 5 }),
    ];

    const a = buildRuleVersionFingerprint(99, rules, { now: new Date('2026-02-24T12:00:00.000Z') });
    const b = buildRuleVersionFingerprint(99, [...rules].reverse(), { now: new Date('2026-02-24T12:00:00.000Z') });

    expect(a.ruleCount).toBe(2);
    expect(a.fingerprint).toMatch(/^rv_[a-f0-9]{8}$/);
    expect(a.fingerprint).toBe(b.fingerprint);
  });

  it('changes fingerprint when rule details change', () => {
    const baseRules = [makeRule({ id: 1, cardId: 77, category: 'base', rate: 0.01 })];
    const changedRules = [makeRule({ id: 1, cardId: 77, category: 'base', rate: 0.015 })];

    const base = buildRuleVersionFingerprint(77, baseRules);
    const changed = buildRuleVersionFingerprint(77, changedRules);
    expect(base.fingerprint).not.toBe(changed.fingerprint);
  });

  it('builds provenance descriptors with stable source ids', () => {
    const descriptor = buildRuleProvenanceDescriptor({
      source: 'merchant_matrix',
      cardId: 10,
      merchantKey: 'swiggy',
      ruleFingerprint: 'rv_abc12345',
      notes: ['matrix_rule_match'],
    });

    expect(descriptor.sourceId).toBe('merchant_matrix:swiggy');
    expect(descriptor.sourceVersion).toBe('rv_abc12345');
    expect(descriptor.notes).toContain('card:10');
    expect(descriptor.notes).toContain('merchant:swiggy');
  });
});

