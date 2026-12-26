import type { ExperimentRolloutConfig } from '@/experiments/rolloutConfig';

// ---------------------------------------------------------------------------
// In-memory rollout config store (ICO-35)
//
// Populated from remote config at app startup or when configs change.
// Missing key = no config = old default-assignment behavior.
// ---------------------------------------------------------------------------

const configMap = new Map<string, ExperimentRolloutConfig>();

export function getRolloutConfig(experimentKey: string): ExperimentRolloutConfig | null {
  return configMap.get(experimentKey) ?? null;
}

export function setRolloutConfigs(configs: ExperimentRolloutConfig[]): void {
  for (const config of configs) {
    configMap.set(config.experimentKey, config);
  }
}

export function clearRolloutConfigs(): void {
  configMap.clear();
}

export function getAllRolloutConfigs(): ExperimentRolloutConfig[] {
  return [...configMap.values()];
}
