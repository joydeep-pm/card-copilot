import type { ExperimentRolloutConfig } from '@/experiments/rolloutConfig';
import { resolveExperimentRollout } from '@/experiments/rolloutConfig';
import { getRolloutConfig } from '@/experiments/rolloutConfigStore';

export interface ExperimentVariantDefinition {
  key: string;
  weight: number;
}

export interface ExperimentDefinition {
  key: string;
  salt: string;
  variants: ExperimentVariantDefinition[];
}

export type ExperimentAssignments = Record<string, string>;

export interface IcoExperimentContextInput {
  userId: number;
  merchantId?: number | null;
  merchantCategory?: string | null;
}

export const ICO_EXPERIMENT_DEFINITIONS: ExperimentDefinition[] = [
  {
    key: 'recommendation_rank_tie_break_v1',
    salt: 'ico35-rank-tie-break-v1',
    variants: [
      { key: 'stable', weight: 70 },
      { key: 'issuer_then_name', weight: 30 },
    ],
  },
  {
    key: 'milestone_nudge_order_v1',
    salt: 'ico35-nudge-order-v1',
    variants: [
      { key: 'urgency_then_card', weight: 60 },
      { key: 'urgency_then_merchant', weight: 40 },
    ],
  },
  {
    key: 'post_tx_feedback_copy_v1',
    salt: 'ico35-post-tx-copy-v1',
    variants: [
      { key: 'compact', weight: 50 },
      { key: 'delta_first', weight: 50 },
    ],
  },
];

function normalizeSeedPart(value: string | number | null | undefined): string {
  if (value == null) return '';
  return String(value).trim().toLowerCase();
}

// FNV-1a 32-bit hash for deterministic, dependency-free bucketing.
export function hashExperimentSeed(seed: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function getBucketPercent(seed: string): number {
  return hashExperimentSeed(seed) % 100;
}

export function assignExperimentVariant(
  definition: ExperimentDefinition,
  subjectKey: string
): string {
  const variants = definition.variants.filter((variant) => variant.weight > 0);
  if (variants.length === 0) return 'control';

  const totalWeight = variants.reduce((sum, variant) => sum + variant.weight, 0);
  if (totalWeight <= 0) return variants[0].key;

  const bucket = hashExperimentSeed(`${definition.salt}:${subjectKey}`) % totalWeight;
  let cursor = 0;
  for (const variant of variants) {
    cursor += variant.weight;
    if (bucket < cursor) {
      return variant.key;
    }
  }
  return variants[variants.length - 1].key;
}

export function resolveExperimentAssignments(
  definitions: ExperimentDefinition[],
  subjectKey: string
): ExperimentAssignments {
  return definitions.reduce<ExperimentAssignments>((acc, definition) => {
    acc[definition.key] = assignExperimentVariant(definition, subjectKey);
    return acc;
  }, {});
}

export function buildIcoExperimentSubjectKey(input: IcoExperimentContextInput): string {
  const userPart = `u:${Number.isFinite(input.userId) ? input.userId : 0}`;
  const merchantPart = `m:${normalizeSeedPart(input.merchantId)}`;
  const categoryPart = `c:${normalizeSeedPart(input.merchantCategory)}`;
  return [userPart, merchantPart, categoryPart].join('|');
}

export function getIcoExperimentAssignments(
  input: IcoExperimentContextInput
): ExperimentAssignments {
  return resolveExperimentAssignments(
    ICO_EXPERIMENT_DEFINITIONS,
    buildIcoExperimentSubjectKey(input)
  );
}

// ---------------------------------------------------------------------------
// Rollout-config-aware assignment (ICO-35)
// ---------------------------------------------------------------------------

/**
 * Config-aware variant assignment.
 * When rollout config is present, it gates or overrides assignment.
 * When config is missing/undefined, falls back to standard assignment.
 */
export function assignExperimentVariantWithConfig(
  definition: ExperimentDefinition,
  subjectKey: string,
  config?: ExperimentRolloutConfig | null
): { variant: string; source: string } {
  const defaultVariant = assignExperimentVariant(definition, subjectKey);

  if (!config) {
    return { variant: defaultVariant, source: 'default' };
  }

  const bucketPct = getBucketPercent(`${definition.salt}:${subjectKey}`);
  const resolution = resolveExperimentRollout(definition, config, bucketPct, defaultVariant);

  // If allocation includes this subject and no override, use the real assignment
  if (resolution.source === 'allocation' && resolution.reason.includes('included')) {
    return { variant: defaultVariant, source: 'allocation' };
  }

  return { variant: resolution.variant, source: resolution.source };
}

// ---------------------------------------------------------------------------
// Batch config-aware assignment for all ICO experiments (ICO-35)
// ---------------------------------------------------------------------------

export interface ConfigAwareAssignment {
  variant: string;
  source: string;
}

export type ConfigAwareExperimentAssignments = Record<string, ConfigAwareAssignment>;

/**
 * Resolves all ICO experiment assignments using rollout configs from the store.
 * Each result includes the resolved variant and the assignment source
 * (override | allocation | default | disabled).
 */
export function getIcoExperimentAssignmentsWithConfig(
  input: IcoExperimentContextInput
): ConfigAwareExperimentAssignments {
  const subjectKey = buildIcoExperimentSubjectKey(input);
  return ICO_EXPERIMENT_DEFINITIONS.reduce<ConfigAwareExperimentAssignments>((acc, definition) => {
    const config = getRolloutConfig(definition.key);
    acc[definition.key] = assignExperimentVariantWithConfig(definition, subjectKey, config);
    return acc;
  }, {});
}

