import { buildRuleVersionRegistryReport, diffRuleVersionFingerprints } from '@/recommendation/ruleVersionRegistry';
import type { RuleVersionFingerprint } from '@/recommendation/ruleMetadata';

function fp(cardId: number, fingerprint: string, ruleCount: number): RuleVersionFingerprint {
  return { cardId, fingerprint, ruleCount, generatedAt: new Date(0).toISOString() };
}

describe('recommendation/ruleVersionRegistry', () => {
  it('diffs added/removed/updated/unchanged rule fingerprints', () => {
    const changes = diffRuleVersionFingerprints(
      [fp(1, 'a', 2), fp(2, 'b', 1), fp(3, 'c', 4)],
      [fp(2, 'b2', 2), fp(3, 'c', 4), fp(4, 'd', 1)]
    );
    expect(changes.find((x) => x.cardId === 1)?.changeType).toBe('removed');
    expect(changes.find((x) => x.cardId === 2)?.changeType).toBe('updated');
    expect(changes.find((x) => x.cardId === 3)?.changeType).toBe('unchanged');
    expect(changes.find((x) => x.cardId === 4)?.changeType).toBe('added');
  });

  it('builds registry report across snapshots', () => {
    const report = buildRuleVersionRegistryReport([
      { timestamp: 1, fingerprints: [fp(1, 'a', 2), fp(2, 'b', 1)] },
      { timestamp: 2, fingerprints: [fp(1, 'a2', 3), fp(3, 'c', 1)] },
    ]);
    expect(report.totals.cardsTracked).toBe(3);
    expect(report.totals.updated).toBe(1);
    expect(report.totals.added).toBe(1);
    expect(report.totals.removed).toBe(1);
    expect(report.changedCards).toHaveLength(3);
  });
});
