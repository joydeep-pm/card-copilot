import { canonicalChannel } from './channels';
export interface RuleExpressionContext {
  merchantCategory: string;
  channel: string;
  amount: number;
  merchantMcc?: string | number | null;
  merchantKey?: string | null;
}

interface ConditionalExpressionNode {
  channels?: unknown;
  categories?: unknown;
  mccs?: unknown;
  merchantKeys?: unknown;
  minAmount?: unknown;
  maxAmount?: unknown;
  allOf?: unknown;
  anyOf?: unknown;
  not?: unknown;
}

interface ConditionalRateBranch {
  when?: unknown;
  rate?: unknown;
  pointValue?: unknown;
  capType?: unknown;
  capAmount?: unknown;
}

export interface ConditionalRuleOverride {
  rate: number;
  pointValue?: number;
  capType?: string | null;
  capAmount?: number | null;
  matched: boolean;
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function toNodeArray(value: unknown): ConditionalExpressionNode[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is ConditionalExpressionNode => !!item && typeof item === 'object' && !Array.isArray(item));
}

function normalizeMcc(value: string | number | null | undefined): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(Math.trunc(value));
  if (typeof value === 'string') {
    const digits = value.replace(/[^\d]/g, '');
    return digits.length > 0 ? digits : null;
  }
  return null;
}

function matchesPrimitive(node: ConditionalExpressionNode, context: RuleExpressionContext): boolean {
  const channels = toStringArray(node.channels).map(canonicalChannel);
  if (channels.length > 0 && !channels.includes(canonicalChannel(context.channel))) return false;

  const categories = toStringArray(node.categories);
  if (categories.length > 0 && !categories.includes(context.merchantCategory.trim().toLowerCase())) return false;

  const merchantMcc = normalizeMcc(context.merchantMcc);
  const mccs = toStringArray(node.mccs);
  if (mccs.length > 0 && (!merchantMcc || !mccs.includes(merchantMcc))) return false;

  const merchantKey = (context.merchantKey ?? '').trim().toLowerCase();
  const merchantKeys = toStringArray(node.merchantKeys);
  if (merchantKeys.length > 0 && (!merchantKey || !merchantKeys.includes(merchantKey))) return false;

  const minAmount = toNumber(node.minAmount);
  if (minAmount !== null && context.amount < minAmount) return false;
  const maxAmount = toNumber(node.maxAmount);
  if (maxAmount !== null && context.amount > maxAmount) return false;

  return true;
}

function matchesExpressionNode(node: ConditionalExpressionNode, context: RuleExpressionContext): boolean {
  if (!matchesPrimitive(node, context)) return false;

  const allOf = toNodeArray(node.allOf);
  if (allOf.length > 0 && !allOf.every((entry) => matchesExpressionNode(entry, context))) return false;

  const anyOf = toNodeArray(node.anyOf);
  if (anyOf.length > 0 && !anyOf.some((entry) => matchesExpressionNode(entry, context))) return false;

  if (node.not && typeof node.not === 'object' && !Array.isArray(node.not)) {
    if (matchesExpressionNode(node.not as ConditionalExpressionNode, context)) return false;
  }

  return true;
}

function parseBranches(exclusions: unknown): ConditionalRateBranch[] {
  if (!exclusions || typeof exclusions !== 'object' || Array.isArray(exclusions)) return [];
  const raw = (exclusions as Record<string, unknown>).conditionalRates;
  if (!Array.isArray(raw)) return [];
  return raw.filter((entry): entry is ConditionalRateBranch => !!entry && typeof entry === 'object' && !Array.isArray(entry));
}

export function resolveConditionalRuleOverride(
  exclusions: unknown,
  context: RuleExpressionContext
): ConditionalRuleOverride | null {
  const branches = parseBranches(exclusions);
  if (branches.length === 0) return null;

  for (const branch of branches) {
    const when =
      branch.when && typeof branch.when === 'object' && !Array.isArray(branch.when)
        ? (branch.when as ConditionalExpressionNode)
        : null;
    const whenMatches = when ? matchesExpressionNode(when, context) : true;
    if (!whenMatches) continue;

    const rate = toNumber(branch.rate);
    if (rate === null || rate <= 0) continue;
    const pointValue = toNumber(branch.pointValue);
    const capAmount = toNumber(branch.capAmount);
    const capType =
      typeof branch.capType === 'string' && branch.capType.trim().length > 0
        ? branch.capType.trim().toLowerCase()
        : null;

    return {
      rate,
      pointValue: pointValue !== null && pointValue > 0 ? pointValue : undefined,
      capType,
      capAmount: capAmount !== null && capAmount > 0 ? capAmount : null,
      matched: true,
    };
  }

  return null;
}
