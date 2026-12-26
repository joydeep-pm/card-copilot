import type { ExperimentDefinition } from '@/experiments/assignment';

// ---------------------------------------------------------------------------
// Rollout config model
// ---------------------------------------------------------------------------

export interface ExperimentRolloutConfig {
  /** Must match an ExperimentDefinition key */
  experimentKey: string;
  /** Master kill-switch: false = experiment never fires */
  enabled: boolean;
  /** Allocation percentage 0-100 (traffic eligible for experiment) */
  allocationPct: number;
  /** Optional forced variant — bypasses normal assignment */
  overrideVariant?: string | null;
}

export type RolloutResolutionSource = 'override' | 'allocation' | 'default' | 'disabled';

export interface RolloutResolution {
  experimentKey: string;
  variant: string;
  source: RolloutResolutionSource;
  reason: string;
}

// ---------------------------------------------------------------------------
// Resolution logic: override > allocation > default
// ---------------------------------------------------------------------------

export function resolveExperimentRollout(
  definition: ExperimentDefinition,
  config: ExperimentRolloutConfig | undefined | null,
  subjectBucketPct: number,
  defaultVariant: string
): RolloutResolution {
  // No config = backward-compatible old behavior
  if (!config) {
    return {
      experimentKey: definition.key,
      variant: defaultVariant,
      source: 'default',
      reason: 'No rollout config present; using default assignment.',
    };
  }

  // Disabled = skip experiment entirely
  if (!config.enabled) {
    return {
      experimentKey: definition.key,
      variant: defaultVariant,
      source: 'disabled',
      reason: 'Experiment disabled via rollout config.',
    };
  }

  // Override = forced variant
  if (config.overrideVariant != null && config.overrideVariant.trim() !== '') {
    const knownVariant = definition.variants.find(
      (v) => v.key === config.overrideVariant!.trim()
    );
    return {
      experimentKey: definition.key,
      variant: knownVariant ? knownVariant.key : config.overrideVariant.trim(),
      source: 'override',
      reason: `Override variant "${config.overrideVariant.trim()}" applied.`,
    };
  }

  // Allocation gate
  const clampedPct = Math.max(0, Math.min(100, config.allocationPct));
  if (subjectBucketPct >= clampedPct) {
    return {
      experimentKey: definition.key,
      variant: defaultVariant,
      source: 'allocation',
      reason: `Subject bucket ${subjectBucketPct}% >= allocation ${clampedPct}%; excluded.`,
    };
  }

  // Within allocation — use standard assignment (caller handles actual variant)
  return {
    experimentKey: definition.key,
    variant: defaultVariant,
    source: 'allocation',
    reason: `Subject bucket ${subjectBucketPct}% < allocation ${clampedPct}%; included.`,
  };
}

// ---------------------------------------------------------------------------
// Config compliance health check
// ---------------------------------------------------------------------------

export interface RolloutConfigHealthIssue {
  key: 'disabled_experiment' | 'low_allocation' | 'override_active' | 'allocation_anomaly';
  severity: 'warning' | 'error';
  message: string;
}

export interface RolloutConfigHealthReport {
  configs: number;
  enabledCount: number;
  disabledCount: number;
  overrideCount: number;
  avgAllocationPct: number | null;
  issues: RolloutConfigHealthIssue[];
  status: 'pass' | 'warn' | 'fail';
}

export function buildRolloutConfigHealthReport(
  configs: ExperimentRolloutConfig[],
  options?: {
    lowAllocationWarnPct?: number;
    actualExposuresByKey?: Record<string, { actual: number; expected: number }>;
  }
): RolloutConfigHealthReport {
  const lowAllocationWarnPct = options?.lowAllocationWarnPct ?? 10;
  const actualExposures = options?.actualExposuresByKey ?? {};
  const issues: RolloutConfigHealthIssue[] = [];

  let enabledCount = 0;
  let disabledCount = 0;
  let overrideCount = 0;
  let allocationSum = 0;

  for (const config of configs) {
    if (!config.enabled) {
      disabledCount += 1;
      issues.push({
        key: 'disabled_experiment',
        severity: 'warning',
        message: `${config.experimentKey} is disabled via rollout config.`,
      });
    } else {
      enabledCount += 1;
      allocationSum += Math.max(0, Math.min(100, config.allocationPct));
    }

    if (config.overrideVariant != null && config.overrideVariant.trim() !== '') {
      overrideCount += 1;
      issues.push({
        key: 'override_active',
        severity: 'warning',
        message: `${config.experimentKey} has override variant "${config.overrideVariant}".`,
      });
    }

    if (config.enabled && config.allocationPct < lowAllocationWarnPct) {
      issues.push({
        key: 'low_allocation',
        severity: 'warning',
        message: `${config.experimentKey} allocation is ${config.allocationPct}% (below ${lowAllocationWarnPct}% threshold).`,
      });
    }

    // Allocation anomaly: actual vs configured divergence
    const exposure = actualExposures[config.experimentKey];
    if (exposure && config.enabled) {
      const diff = Math.abs(exposure.actual - exposure.expected);
      if (diff > 15) {
        issues.push({
          key: 'allocation_anomaly',
          severity: diff > 30 ? 'error' : 'warning',
          message: `${config.experimentKey} actual exposure deviates by ${diff.toFixed(1)}pp from configured allocation.`,
        });
      }
    }
  }

  const avgAllocationPct = enabledCount > 0
    ? Number((allocationSum / enabledCount).toFixed(1))
    : null;

  const hasError = issues.some((i) => i.severity === 'error');
  const status: RolloutConfigHealthReport['status'] =
    hasError ? 'fail' : issues.length > 0 ? 'warn' : 'pass';

  return {
    configs: configs.length,
    enabledCount,
    disabledCount,
    overrideCount,
    avgAllocationPct,
    issues,
    status,
  };
}
