import {
  getRolloutConfig,
  setRolloutConfigs,
  clearRolloutConfigs,
  getAllRolloutConfigs,
} from '@/experiments/rolloutConfigStore';
import type { ExperimentRolloutConfig } from '@/experiments/rolloutConfig';

afterEach(() => clearRolloutConfigs());

describe('rolloutConfigStore', () => {
  const config: ExperimentRolloutConfig = {
    experimentKey: 'test_exp',
    enabled: true,
    allocationPct: 80,
  };

  it('returns null for unknown keys', () => {
    expect(getRolloutConfig('nonexistent')).toBeNull();
  });

  it('stores and retrieves configs', () => {
    setRolloutConfigs([config]);
    expect(getRolloutConfig('test_exp')).toEqual(config);
  });

  it('returns all stored configs', () => {
    const second: ExperimentRolloutConfig = {
      experimentKey: 'other_exp',
      enabled: false,
      allocationPct: 0,
    };
    setRolloutConfigs([config, second]);
    expect(getAllRolloutConfigs()).toHaveLength(2);
  });

  it('clears all configs', () => {
    setRolloutConfigs([config]);
    clearRolloutConfigs();
    expect(getRolloutConfig('test_exp')).toBeNull();
    expect(getAllRolloutConfigs()).toHaveLength(0);
  });

  it('overwrites existing config for same key', () => {
    setRolloutConfigs([config]);
    const updated = { ...config, allocationPct: 50 };
    setRolloutConfigs([updated]);
    expect(getRolloutConfig('test_exp')!.allocationPct).toBe(50);
  });
});
