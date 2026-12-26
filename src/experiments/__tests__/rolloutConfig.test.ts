import type { ExperimentDefinition } from '@/experiments/assignment';
import {
  resolveExperimentRollout,
  buildRolloutConfigHealthReport,
  type ExperimentRolloutConfig,
} from '@/experiments/rolloutConfig';

const definition: ExperimentDefinition = {
  key: 'test_exp',
  salt: 'test-salt',
  variants: [
    { key: 'control', weight: 50 },
    { key: 'variant_a', weight: 50 },
  ],
};

describe('experiments/rolloutConfig — resolution', () => {
  it('returns default when config is missing', () => {
    const result = resolveExperimentRollout(definition, null, 42, 'control');
    expect(result.source).toBe('default');
    expect(result.variant).toBe('control');
  });

  it('returns default when config is undefined', () => {
    const result = resolveExperimentRollout(definition, undefined, 42, 'control');
    expect(result.source).toBe('default');
  });

  it('returns disabled when experiment is switched off', () => {
    const config: ExperimentRolloutConfig = {
      experimentKey: 'test_exp',
      enabled: false,
      allocationPct: 100,
    };
    const result = resolveExperimentRollout(definition, config, 10, 'control');
    expect(result.source).toBe('disabled');
    expect(result.variant).toBe('control');
    expect(result.reason).toContain('disabled');
  });

  it('applies override variant when set', () => {
    const config: ExperimentRolloutConfig = {
      experimentKey: 'test_exp',
      enabled: true,
      allocationPct: 100,
      overrideVariant: 'variant_a',
    };
    const result = resolveExperimentRollout(definition, config, 0, 'control');
    expect(result.source).toBe('override');
    expect(result.variant).toBe('variant_a');
  });

  it('override takes precedence over allocation', () => {
    const config: ExperimentRolloutConfig = {
      experimentKey: 'test_exp',
      enabled: true,
      allocationPct: 0,
      overrideVariant: 'variant_a',
    };
    const result = resolveExperimentRollout(definition, config, 99, 'control');
    expect(result.source).toBe('override');
    expect(result.variant).toBe('variant_a');
  });

  it('excludes subject when bucket >= allocation', () => {
    const config: ExperimentRolloutConfig = {
      experimentKey: 'test_exp',
      enabled: true,
      allocationPct: 50,
    };
    const result = resolveExperimentRollout(definition, config, 75, 'control');
    expect(result.source).toBe('allocation');
    expect(result.variant).toBe('control');
    expect(result.reason).toContain('excluded');
  });

  it('includes subject when bucket < allocation', () => {
    const config: ExperimentRolloutConfig = {
      experimentKey: 'test_exp',
      enabled: true,
      allocationPct: 50,
    };
    const result = resolveExperimentRollout(definition, config, 25, 'control');
    expect(result.source).toBe('allocation');
    expect(result.reason).toContain('included');
  });

  it('clamps allocation to 0-100', () => {
    const configOver: ExperimentRolloutConfig = {
      experimentKey: 'test_exp',
      enabled: true,
      allocationPct: 150,
    };
    const result = resolveExperimentRollout(definition, configOver, 99, 'control');
    expect(result.reason).toContain('included');

    const configUnder: ExperimentRolloutConfig = {
      experimentKey: 'test_exp',
      enabled: true,
      allocationPct: -10,
    };
    const resultExcluded = resolveExperimentRollout(definition, configUnder, 0, 'control');
    expect(resultExcluded.reason).toContain('excluded');
  });
});

describe('experiments/rolloutConfig — health report', () => {
  it('returns pass for fully-enabled normal configs', () => {
    const configs: ExperimentRolloutConfig[] = [
      { experimentKey: 'exp_a', enabled: true, allocationPct: 100 },
      { experimentKey: 'exp_b', enabled: true, allocationPct: 80 },
    ];
    const report = buildRolloutConfigHealthReport(configs);
    expect(report.status).toBe('pass');
    expect(report.enabledCount).toBe(2);
    expect(report.disabledCount).toBe(0);
  });

  it('warns on disabled experiments', () => {
    const configs: ExperimentRolloutConfig[] = [
      { experimentKey: 'exp_a', enabled: false, allocationPct: 100 },
    ];
    const report = buildRolloutConfigHealthReport(configs);
    expect(report.status).toBe('warn');
    expect(report.disabledCount).toBe(1);
    expect(report.issues.some((i) => i.key === 'disabled_experiment')).toBe(true);
  });

  it('warns on override variants', () => {
    const configs: ExperimentRolloutConfig[] = [
      { experimentKey: 'exp_a', enabled: true, allocationPct: 100, overrideVariant: 'variant_b' },
    ];
    const report = buildRolloutConfigHealthReport(configs);
    expect(report.overrideCount).toBe(1);
    expect(report.issues.some((i) => i.key === 'override_active')).toBe(true);
  });

  it('warns on low allocation', () => {
    const configs: ExperimentRolloutConfig[] = [
      { experimentKey: 'exp_a', enabled: true, allocationPct: 5 },
    ];
    const report = buildRolloutConfigHealthReport(configs, { lowAllocationWarnPct: 10 });
    expect(report.issues.some((i) => i.key === 'low_allocation')).toBe(true);
  });

  it('detects allocation anomaly from actual vs expected exposures', () => {
    const configs: ExperimentRolloutConfig[] = [
      { experimentKey: 'exp_a', enabled: true, allocationPct: 50 },
    ];
    const report = buildRolloutConfigHealthReport(configs, {
      actualExposuresByKey: { exp_a: { actual: 90, expected: 50 } },
    });
    expect(report.issues.some((i) => i.key === 'allocation_anomaly')).toBe(true);
    expect(report.status).toBe('fail');
  });

  it('computes average allocation for enabled configs', () => {
    const configs: ExperimentRolloutConfig[] = [
      { experimentKey: 'a', enabled: true, allocationPct: 40 },
      { experimentKey: 'b', enabled: true, allocationPct: 60 },
      { experimentKey: 'c', enabled: false, allocationPct: 100 },
    ];
    const report = buildRolloutConfigHealthReport(configs);
    expect(report.avgAllocationPct).toBe(50);
  });
});
