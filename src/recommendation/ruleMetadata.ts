import type { RewardRule } from '@/db/schema';

export interface RuleVersionFingerprint {
  cardId: number;
  fingerprint: string;
  ruleCount: number;
  generatedAt: string;
}

export interface RuleProvenanceDescriptor {
  source: 'merchant_matrix' | 'db_rule' | 'custom_rule' | 'issuer_terms';
  sourceId: string;
  sourceVersion: string;
  notes: string[];
}

function stableNormalize(value: unknown): string {
  if (value == null) return 'null';
  if (typeof value === 'string') return JSON.stringify(value.trim());
  if (typeof value === 'number' || typeof value === 'boolean') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => stableNormalize(v)).join(',')}]`;
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableNormalize(v)}`).join(',')}}`;
  }
  return JSON.stringify(String(value));
}

// Lightweight deterministic hash (FNV-1a-like) to avoid runtime crypto dependency.
function hashString(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `rv_${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

function serializeRule(rule: RewardRule): string {
  return stableNormalize({
    category: rule.category,
    channels: rule.channels,
    rate: rule.rate,
    pointValue: rule.pointValue,
    capType: rule.capType,
    capAmount: rule.capAmount,
    exclusions: rule.exclusions,
    priority: rule.priority,
  });
}

export function buildRuleVersionFingerprint(
  cardId: number,
  rules: RewardRule[],
  options?: { now?: Date }
): RuleVersionFingerprint {
  const normalized = [...rules]
    .filter((rule) => rule.cardId === cardId)
    .sort((a, b) => {
      if (a.priority !== b.priority) return b.priority - a.priority;
      if (a.category !== b.category) return a.category.localeCompare(b.category);
      return String(a.channels).localeCompare(String(b.channels));
    })
    .map((rule) => serializeRule(rule))
    .join('|');

  return {
    cardId,
    fingerprint: hashString(`${cardId}|${normalized}`),
    ruleCount: rules.filter((rule) => rule.cardId === cardId).length,
    generatedAt: (options?.now ?? new Date()).toISOString(),
  };
}

export function buildRuleProvenanceDescriptor(input: {
  source: 'merchant_matrix' | 'db_rule' | 'custom_rule' | 'issuer_terms';
  cardId?: number | null;
  merchantKey?: string | null;
  ruleId?: number | string | null;
  ruleFingerprint?: string | null;
  notes?: string[];
}): RuleProvenanceDescriptor {
  const notes = [...(input.notes ?? [])];
  if (input.cardId != null) notes.push(`card:${input.cardId}`);
  if (input.merchantKey) notes.push(`merchant:${input.merchantKey}`);
  if (input.ruleId != null) notes.push(`ruleId:${input.ruleId}`);

  const sourceId =
    input.source === 'merchant_matrix'
      ? `merchant_matrix:${input.merchantKey ?? 'unknown'}`
      : input.source === 'custom_rule'
        ? `custom_rule:${input.ruleId ?? 'unknown'}`
        : input.source === 'issuer_terms'
          ? `issuer_terms:${input.ruleId ?? 'unknown'}`
          : `db_rule:${input.ruleId ?? 'unknown'}`;

  const sourceVersion = input.ruleFingerprint?.trim() || 'unknown_version';

  return {
    source: input.source,
    sourceId,
    sourceVersion,
    notes: Array.from(new Set(notes)),
  };
}

