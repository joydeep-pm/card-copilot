import {
  assignExperimentVariant,
  assignExperimentVariantWithConfig,
  buildIcoExperimentSubjectKey,
  getIcoExperimentAssignments,
  getIcoExperimentAssignmentsWithConfig,
  hashExperimentSeed,
  type ExperimentDefinition,
} from '@/experiments/assignment';
import type { ExperimentRolloutConfig } from '@/experiments/rolloutConfig';
import { setRolloutConfigs, clearRolloutConfigs } from '@/experiments/rolloutConfigStore';

describe('experiments/assignment', () => {
  it('produces deterministic hashes', () => {
    expect(hashExperimentSeed('alpha')).toBe(hashExperimentSeed('alpha'));
    expect(hashExperimentSeed('alpha')).not.toBe(hashExperimentSeed('beta'));
  });

  it('builds stable ICO subject keys', () => {
    expect(
      buildIcoExperimentSubjectKey({
        userId: 42,
        merchantId: 1001,
        merchantCategory: 'Dining',
      })
    ).toBe('u:42|m:1001|c:dining');
  });

  it('assigns weighted variants deterministically', () => {
    const definition: ExperimentDefinition = {
      key: 'test_exp',
      salt: 'test-salt',
      variants: [
        { key: 'control', weight: 70 },
        { key: 'variant', weight: 30 },
      ],
    };

    const first = assignExperimentVariant(definition, 'u:1');
    const second = assignExperimentVariant(definition, 'u:1');
    expect(first).toBe(second);
    expect(['control', 'variant']).toContain(first);
  });

  it('returns all ICO experiment assignments', () => {
    const assignments = getIcoExperimentAssignments({
      userId: 7,
      merchantId: 11,
      merchantCategory: 'groceries',
    });

    expect(assignments.recommendation_rank_tie_break_v1).toBeTruthy();
    expect(assignments.milestone_nudge_order_v1).toBeTruthy();
    expect(assignments.post_tx_feedback_copy_v1).toBeTruthy();
  });

  // ------- config-aware assignment (ICO-35) -------

  const configDef: ExperimentDefinition = {
    key: 'test_exp',
    salt: 'test-salt',
    variants: [
      { key: 'control', weight: 50 },
      { key: 'variant_a', weight: 50 },
    ],
  };

  it('falls back to default assignment when config is null', () => {
    const result = assignExperimentVariantWithConfig(configDef, 'u:1', null);
    expect(result.source).toBe('default');
    expect(['control', 'variant_a']).toContain(result.variant);
  });

  it('returns disabled source when config disables experiment', () => {
    const config: ExperimentRolloutConfig = {
      experimentKey: 'test_exp',
      enabled: false,
      allocationPct: 100,
    };
    const result = assignExperimentVariantWithConfig(configDef, 'u:1', config);
    expect(result.source).toBe('disabled');
  });

  it('applies override variant from config', () => {
    const config: ExperimentRolloutConfig = {
      experimentKey: 'test_exp',
      enabled: true,
      allocationPct: 100,
      overrideVariant: 'variant_a',
    };
    const result = assignExperimentVariantWithConfig(configDef, 'u:1', config);
    expect(result.source).toBe('override');
    expect(result.variant).toBe('variant_a');
  });
});

// ------- batch config-aware assignment (ICO-35 consumer wiring) -------

describe('getIcoExperimentAssignmentsWithConfig', () => {
  afterEach(() => clearRolloutConfigs());

  const ctx = { userId: 42, merchantId: 1001, merchantCategory: 'dining' };

  it('returns default source when no configs are in store', () => {
    const assignments = getIcoExperimentAssignmentsWithConfig(ctx);
    expect(assignments.recommendation_rank_tie_break_v1.source).toBe('default');
    expect(assignments.milestone_nudge_order_v1.source).toBe('default');
    expect(assignments.post_tx_feedback_copy_v1.source).toBe('default');
  });

  it('picks up store config for individual experiments', () => {
    setRolloutConfigs([
      { experimentKey: 'milestone_nudge_order_v1', enabled: false, allocationPct: 0 },
    ]);
    const assignments = getIcoExperimentAssignmentsWithConfig(ctx);
    expect(assignments.milestone_nudge_order_v1.source).toBe('disabled');
    // Others unaffected
    expect(assignments.recommendation_rank_tie_break_v1.source).toBe('default');
  });

  it('applies override from store', () => {
    setRolloutConfigs([
      { experimentKey: 'post_tx_feedback_copy_v1', enabled: true, allocationPct: 100, overrideVariant: 'delta_first' },
    ]);
    const assignments = getIcoExperimentAssignmentsWithConfig(ctx);
    expect(assignments.post_tx_feedback_copy_v1.source).toBe('override');
    expect(assignments.post_tx_feedback_copy_v1.variant).toBe('delta_first');
  });
});

