import { canonicalChannel } from './channels';

export interface RuleConditionContext {
  merchantCategory: string;
  channel: string;
  amount: number;
  merchantMcc?: string | number | null;
  merchantKey?: string | null;
}

type PrimitiveExclusions = {
  channels?: unknown;
  categories?: unknown;
  mccs?: unknown;
  merchantKeys?: unknown;
  minAmount?: unknown;
  maxAmount?: unknown;
};

type NestedExclusions = PrimitiveExclusions & {
  allOf?: unknown;
  anyOf?: unknown;
  not?: unknown;
};

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function normalizeMcc(value: string | number | null | undefined): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(Math.trunc(value));
  if (typeof value === 'string') {
    const digits = value.replace(/[^\d]/g, '');
    return digits.length > 0 ? digits : null;
  }
  return null;
}

function parseNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const numeric = Number(value);
    if (Number.isFinite(numeric)) return numeric;
  }
  return null;
}

function matchesPrimitiveExclusions(
  exclusions: PrimitiveExclusions,
  context: RuleConditionContext
): boolean {
  const channels = toStringArray(exclusions.channels).map(canonicalChannel);
  const categories = toStringArray(exclusions.categories);
  const mccs = toStringArray(exclusions.mccs);
  const merchantKeys = toStringArray(exclusions.merchantKeys);
  const merchantMcc = normalizeMcc(context.merchantMcc);
  const merchantKey = (context.merchantKey ?? '').trim().toLowerCase();

  if (channels.includes(canonicalChannel(context.channel))) return true;
  if (categories.includes(context.merchantCategory.trim().toLowerCase())) return true;
  if (merchantMcc && mccs.includes(merchantMcc)) return true;
  if (merchantKey && merchantKeys.includes(merchantKey)) return true;

  const minAmount = parseNumber(exclusions.minAmount);
  const maxAmount = parseNumber(exclusions.maxAmount);
  if (typeof minAmount === 'number' && context.amount >= minAmount) return true;
  if (typeof maxAmount === 'number' && context.amount <= maxAmount) return true;

  return false;
}

function toNestedArray(value: unknown): NestedExclusions[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is NestedExclusions => !!item && typeof item === 'object' && !Array.isArray(item));
}

function evaluateNestedExclusions(
  exclusions: NestedExclusions,
  context: RuleConditionContext
): boolean {
  const primitiveMatch = matchesPrimitiveExclusions(exclusions, context);
  if (primitiveMatch) return true;

  const allOf = toNestedArray(exclusions.allOf);
  if (allOf.length > 0 && allOf.every((node) => evaluateNestedExclusions(node, context))) {
    return true;
  }

  const anyOf = toNestedArray(exclusions.anyOf);
  if (anyOf.length > 0 && anyOf.some((node) => evaluateNestedExclusions(node, context))) {
    return true;
  }

  if (exclusions.not && typeof exclusions.not === 'object' && !Array.isArray(exclusions.not)) {
    const notResult = evaluateNestedExclusions(exclusions.not as NestedExclusions, context);
    if (!notResult) return true;
  }

  return false;
}

export function isRuleExcludedByConditions(
  exclusionsRaw: unknown,
  context: RuleConditionContext
): boolean {
  if (!exclusionsRaw) return false;

  if (Array.isArray(exclusionsRaw)) {
    const list = exclusionsRaw
      .filter((entry): entry is string => typeof entry === 'string')
      .map((entry) => entry.trim().toLowerCase());
    const merchantMcc = normalizeMcc(context.merchantMcc);
    return (
      list.map(canonicalChannel).includes(canonicalChannel(context.channel)) ||
      list.includes(context.merchantCategory.trim().toLowerCase()) ||
      (!!merchantMcc && list.includes(merchantMcc))
    );
  }

  if (typeof exclusionsRaw === 'object') {
    return evaluateNestedExclusions(exclusionsRaw as NestedExclusions, context);
  }

  return false;
}

