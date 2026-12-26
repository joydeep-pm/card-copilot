import {
  buildRuleVersionMetadataKey,
  buildRuleVersionSnapshot,
  getRuleVersionRegistryReportForUser,
  recordRuleVersionSnapshotForUser,
  type RuleVersionRegistryMetadataAdapter,
} from '@/db/operations/ruleVersionLifecycle';
import type { RewardRule } from '@/db/schema';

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
    createdAt: new Date('2026-02-28T00:00:00.000Z'),
    updatedAt: new Date('2026-02-28T00:00:00.000Z'),
    ...overrides,
  } as RewardRule;
}

function createAdapter(seed?: Record<string, string>): RuleVersionRegistryMetadataAdapter & { store: Map<string, string> } {
  const store = new Map<string, string>(seed ? Object.entries(seed) : []);
  return {
    store,
    async readValue(key: string) {
      return store.get(key) ?? null;
    },
    async writeValue(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('db/operations/ruleVersionLifecycle', () => {
  it('builds deterministic metadata keys and snapshots', () => {
    expect(buildRuleVersionMetadataKey(22)).toBe('rule_version_registry_v1:user:22');
    expect(buildRuleVersionMetadataKey(-4)).toBe('rule_version_registry_v1:user:0');

    const now = new Date('2026-02-28T08:00:00.000Z');
    const snapshot = buildRuleVersionSnapshot({
      cardDbIds: [42, 42, 11],
      rewardRules: [
        makeRule({ id: 1, cardId: 11, rate: 0.01 }),
        makeRule({ id: 2, cardId: 42, rate: 0.03 }),
      ],
      now,
    });

    expect(snapshot).not.toBeNull();
    expect(snapshot?.timestamp).toBe(now.getTime());
    expect(snapshot?.fingerprints.map((entry) => entry.cardId)).toEqual([11, 42]);
  });

  it('stores first snapshot and skips unchanged snapshots on repeated runs', async () => {
    const adapter = createAdapter();
    const rewardRules = [
      makeRule({ id: 1, cardId: 100, rate: 0.01 }),
      makeRule({ id: 2, cardId: 200, rate: 0.02 }),
    ];

    const first = await recordRuleVersionSnapshotForUser({
      userId: 9,
      cardDbIds: [100, 200],
      rewardRules,
      now: new Date('2026-02-28T09:00:00.000Z'),
      adapter,
    });
    expect(first.stored).toBe(true);
    expect(first.report.snapshots).toBe(1);
    expect(first.report.changedCards).toHaveLength(0);

    const second = await recordRuleVersionSnapshotForUser({
      userId: 9,
      cardDbIds: [100, 200],
      rewardRules,
      now: new Date('2026-02-28T09:30:00.000Z'),
      adapter,
    });
    expect(second.stored).toBe(false);
    expect(second.report.snapshots).toBe(1);
    expect(second.report.changedCards).toHaveLength(0);
  });

  it('records a new snapshot when fingerprints change and surfaces drift in report', async () => {
    const adapter = createAdapter();
    const baselineRules = [
      makeRule({ id: 1, cardId: 101, rate: 0.01 }),
      makeRule({ id: 2, cardId: 202, rate: 0.02 }),
    ];
    const changedRules = [
      makeRule({ id: 1, cardId: 101, rate: 0.015 }),
      makeRule({ id: 2, cardId: 202, rate: 0.02 }),
    ];

    await recordRuleVersionSnapshotForUser({
      userId: 11,
      cardDbIds: [101, 202],
      rewardRules: baselineRules,
      now: new Date('2026-02-28T10:00:00.000Z'),
      adapter,
    });
    const updated = await recordRuleVersionSnapshotForUser({
      userId: 11,
      cardDbIds: [101, 202],
      rewardRules: changedRules,
      now: new Date('2026-02-28T11:00:00.000Z'),
      adapter,
    });

    expect(updated.stored).toBe(true);
    expect(updated.report.snapshots).toBe(2);
    expect(updated.report.changedCards).toHaveLength(1);
    expect(updated.report.changedCards[0]?.cardId).toBe(101);
    expect(updated.report.changedCards[0]?.changeType).toBe('updated');
  });

  it('falls back safely when persisted payload is malformed', async () => {
    const key = buildRuleVersionMetadataKey(77);
    const adapter = createAdapter({
      [key]: '{ this is not json',
    });

    const report = await getRuleVersionRegistryReportForUser(77, { adapter });
    expect(report.snapshots).toBe(0);
    expect(report.changedCards).toHaveLength(0);
    expect(report.totals.cardsTracked).toBe(0);
  });
});
