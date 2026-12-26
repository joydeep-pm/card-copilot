import type { RewardBreakdown, UserCardWithDetails } from './types';
import type { MerchantRewardMatrix, RewardRule, UserCustomRewardRule } from '@/db/schema';
import type { MilestoneWithProgress } from '@/milestone/types';
import { usedCardId, type CapPeriodUsage, type CardCapUsageSnapshot } from './capUsage';
import { calculateMilestoneProximity } from '@/milestone/proximity';
import { isRuleExcludedByConditions } from './ruleConditions';
import { canonicalChannel } from './channels';
import { getMilestoneSpendStatus, PERSONAL_GOAL } from '@/catalogue/milestoneSpend';
import { getIssuerReward, hasIssuerTerms } from './issuerTerms';
import type { TransactionLog } from '@/db/operations/transactions';
import { merchantKeyCandidates } from './merchantKey';
import { resolveConditionalRuleOverride } from './ruleExpressions';
import { SCORING_WEIGHTS, MAX_EXPECTED_REWARD_RATE } from './config';

export type RuleSource =
  | 'merchant_matrix'
  | 'db_category_channel'
  | 'db_category'
  | 'db_base'
  | 'custom_fallback'
  | 'issuer_terms';

export interface ScoredCard {
  userCardId: number;
  cardDbId: number;
  cardName: string;
  issuer: string;
  network: string;
  reward: RewardBreakdown;
  score: number;
  ruleSource: RuleSource;
  sourceRuleId: number | string | null;
  sourceVersion: string | null;
  sourceMerchantKey: string | null;
  matchedCategory: string;
  matchedChannel: string;
  assumptions: string[];
}

type RuleLike = {
  category: string;
  channels: unknown;
  rate: number;
  pointValue: number;
  capType: string | null;
  capAmount: number | null;
  priority: number;
  source: RuleSource;
  sourceRuleId: number | string | null;
  sourceVersion: string | null;
  sourceMerchantKey: string | null;
  assumptions: string[];
};

type RuleContext = {
  merchantName?: string;
  /** Logged transactions, newest first. Empty or absent means usage is unknown. */
  transactions?: TransactionLog[];
  merchantMcc?: string | number | null;
  merchantKey?: string | null;
  capUsageByUserCardId?: Record<number, CardCapUsageSnapshot>;
  activePromoOffer?: {
    bonusRate: number;
    confidence: number;
    expiresAt: string;
    expiresInDays: number;
    reasons: string[];
  } | null;
};

function getRuleChannels(channels: unknown): string[] {
  return rawRuleChannels(channels).map(canonicalChannel);
}

function rawRuleChannels(channels: unknown): string[] {
  if (Array.isArray(channels)) {
    return channels.filter((channel): channel is string => typeof channel === 'string');
  }
  if (typeof channels === 'string') {
    try {
      const parsed = JSON.parse(channels);
      if (Array.isArray(parsed)) {
        return parsed.filter((channel): channel is string => typeof channel === 'string');
      }
    } catch {
      return [channels];
    }
  }
  return [];
}

type CapPeriod = 'monthly' | 'quarterly' | 'annual';

function normalizeCapType(capType: string | null | undefined): CapPeriod | 'transaction' | null {
  if (!capType) return null;
  const normalized = capType.trim().toLowerCase();
  if (normalized === 'monthly' || normalized === 'quarterly' || normalized === 'annual' || normalized === 'transaction') {
    return normalized;
  }
  return null;
}

function normalizeMcc(value: string | number | null | undefined): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(Math.trunc(value));
  if (typeof value === 'string') {
    const digits = value.replace(/[^\d]/g, '');
    return digits.length > 0 ? digits : null;
  }
  return null;
}

function extractMccFromRuleCategory(category: string): string | null {
  const normalized = category.trim().toLowerCase();
  const match = normalized.match(/^mcc(?:[:_-])?(\d{3,6})$/);
  return match ? match[1] : null;
}

function supportsChannel(ruleChannels: string[], channel: string): boolean {
  if (ruleChannels.length === 0) return true;
  return ruleChannels.includes(channel) || ruleChannels.includes('any');
}

function withConditionalOverride(
  base: RuleLike,
  exclusions: unknown,
  context: {
    merchantCategory: string;
    channel: string;
    amount: number;
    merchantMcc?: string | number | null;
    merchantKey?: string | null;
  }
): RuleLike {
  const override = resolveConditionalRuleOverride(exclusions, {
    merchantCategory: context.merchantCategory,
    channel: context.channel,
    amount: context.amount,
    merchantMcc: context.merchantMcc ?? null,
    merchantKey: context.merchantKey ?? null,
  });
  if (!override?.matched) return base;
  return {
    ...base,
    rate: override.rate,
    pointValue: override.pointValue ?? base.pointValue,
    capType: typeof override.capType === 'string' ? override.capType : base.capType,
    capAmount: typeof override.capAmount === 'number' ? override.capAmount : base.capAmount,
    assumptions: [...base.assumptions, 'conditional_expression_match'],
  };
}

/**
 * Score a single card for the given transaction
 */
export function scoreCard(
  card: UserCardWithDetails,
  merchantCategory: string,
  rawChannel: string,
  amount: number,
  allRules: RewardRule[],
  milestones: MilestoneWithProgress[] = [],
  merchantRules: MerchantRewardMatrix[] = [],
  customRules: UserCustomRewardRule[] = [],
  context?: RuleContext
): ScoredCard | null {
  const channel = canonicalChannel(rawChannel);

  if (!card.cardDbId) {
    return null; // Can't score cards without DB link
  }

  // Rules for this card. A card with no DB rules may still score from an exact
  // merchant-matrix row or a saved custom rule, so an empty list is not terminal.
  const cardRules = allRules.filter((rule) => rule.cardId === card.cardDbId);
  const mccForRules = normalizeMcc(context?.merchantMcc ?? null);
  const conditionContext = {
    merchantCategory,
    channel,
    amount,
    merchantMcc: context?.merchantMcc ?? null,
    merchantKey: context?.merchantKey ?? null,
  };

  // Precedence (highest first):
  //   1. rate the user saved for this card and exact merchant
  //   2. issuer_terms: published terms, for cards that have them. Shipped rates are never a
  //      fallback for these cards, because they would hide an exclusion.
  //   3. merchant_matrix: exact merchant identity, channel-eligible, scoreable rate
  //   4. db MCC / category rules, then the base/all rule
  // Exactly one rule is selected; rates are never summed across sources.
  // Exclusions always win: if any rule applicable to this context (same category,
  // matching MCC, base or all) is excluded for it, matrix and custom rules do not apply.
  const exclusionApplies = cardRules.some((rule) => {
    const applicable =
      rule.category === merchantCategory ||
      rule.category === 'base' ||
      rule.category === 'all' ||
      (mccForRules !== null && extractMccFromRuleCategory(rule.category) === mccForRules);
    return (
      applicable &&
      supportsChannel(getRuleChannels(rule.channels), channel) &&
      isRuleExcludedByConditions(rule.exclusions, conditionContext)
    );
  });

  const bestMerchantRule = exclusionApplies ? null : findBestMerchantRule(merchantRules, channel);
  const bestDbRule = findBestRule(cardRules, merchantCategory, channel, amount, context);
  const bestCustomRule = exclusionApplies ? null : findBestCustomRule(customRules, channel);

  const followsIssuerTerms = !bestCustomRule && hasIssuerTerms(card.issuer, card.cardName);
  const issuerReward = followsIssuerTerms
    ? getIssuerReward({
        issuer: card.issuer,
        cardName: card.cardName,
        spend: { merchantName: context?.merchantName ?? '', channel, amount },
        cardHistory: (context?.transactions ?? []).filter((tx) => usedCardId(tx) === card.id),
      })
    : null;

  const bestRule: RuleLike | null = followsIssuerTerms
    ? issuerReward && {
        category: issuerReward.accelerated ? 'travel' : 'base',
        channels: [channel],
        // The rate this amount earns, after spend blocks and caps.
        rate: amount > 0 ? issuerReward.valueInr / amount : 0,
        pointValue: issuerReward.pointValueInr,
        capType: null,
        capAmount: null,
        priority: 0,
        source: 'issuer_terms',
        sourceRuleId: issuerReward.terms.id,
        sourceVersion: `issuer:${issuerReward.terms.id}:${issuerReward.terms.sources[0].retrieved}`,
        sourceMerchantKey: null,
        assumptions: issuerReward.assumptions,
      }
    : bestCustomRule ?? bestMerchantRule ?? bestDbRule;

  if (!bestRule) {
    return null;
  }

  // Filter milestones to current card
  // Excluded spend earns nothing, so milestones and promos must not lift the card. Spend that does
  // not count towards the bank's milestone must not be nudged towards it either.
  const excluded = issuerReward?.excluded ?? false;
  const milestoneSpend = getMilestoneSpendStatus(card.issuer, card.cardName, context?.merchantName ?? '');
  const cardMilestones = excluded ? [] : milestones.filter((m) =>
    m.userCardId === card.id && (m.bonusType === PERSONAL_GOAL || milestoneSpend === 'counts')
  );

  // Calculate milestone proximity
  const proximityResult = calculateMilestoneProximity(cardMilestones, amount);

  // Compute reward breakdown with milestone data
  const breakdown = computeRewardBreakdown(
    bestRule,
    amount,
    issuerReward ? [] : cardRules,
    proximityResult,
    card.id,
    context?.capUsageByUserCardId,
    excluded ? null : context?.activePromoOffer
  );

  const reward = issuerReward
    ? {
        ...breakdown,
        rewardType: issuerReward.terms.unit,
        baseRate: (issuerReward.terms.base.points / issuerReward.terms.base.per) * issuerReward.pointValueInr,
      }
    : breakdown;

  // Rank on the value this transaction actually earns (after caps), not the headline rate:
  // a card whose cap is exhausted must not outrank an uncapped card on its nominal rate.
  const realizedRate = amount > 0 ? reward.cashValue / amount : reward.effectiveRate;

  // Period caps need usage history. Without it headroom is unknown, not zero usage.
  const assumptions = [...bestRule.assumptions];
  // Shipped rates carry no issuer source yet. A custom rate is the user's own statement.
  if (bestRule.source !== 'custom_fallback' && !issuerReward) assumptions.push('issuer_terms_unverified');
  if (
    reward.capType !== null &&
    reward.capType !== 'transaction' &&
    reward.capAmount !== null
  ) {
    // No statement date is stored, so cap periods follow the calendar.
    assumptions.push(context?.capUsageByUserCardId?.[card.id] ? 'calendar_period_assumed' : 'cap_usage_unknown');
  }

  let score: number;
  if (milestones.length > 0) {
    // Phase 4: Composite scoring with milestone weighting
    const normalizedRewardRate = Math.min(realizedRate / MAX_EXPECTED_REWARD_RATE, 1.0);
    score = (normalizedRewardRate * SCORING_WEIGHTS.rewardRate) + (proximityResult.proximity * SCORING_WEIGHTS.milestoneProximity);
  } else {
    // Preserve Phase 3 behavior when no milestones (graceful fallback)
    score = realizedRate;
  }

  const ruleChannels = getRuleChannels(bestRule.channels);

  return {
    userCardId: card.id,
    cardDbId: card.cardDbId,
    cardName: card.cardName || card.displayName,
    issuer: card.issuer || 'Unknown',
    network: card.network,
    reward,
    score,
    ruleSource: bestRule.source,
    sourceRuleId: bestRule.sourceRuleId,
    sourceVersion: bestRule.sourceVersion,
    sourceMerchantKey: bestRule.sourceMerchantKey,
    matchedCategory: bestRule.category,
    matchedChannel: ruleChannels[0] ?? channel,
    assumptions,
  };
}

/**
 * Find the best matching reward rule for the transaction
 * Priority: category+channel match > category match > base rule
 */
function findBestRule(
  rules: RewardRule[],
  merchantCategory: string,
  channel: string,
  amount: number,
  context?: RuleContext
): RuleLike | null {
  // Sort by priority descending and skip excluded rules for this context.
  const sortedRules = [...rules]
    .filter(
      (rule) =>
        !isRuleExcludedByConditions(rule.exclusions, {
          merchantCategory,
          channel,
          amount,
          merchantMcc: context?.merchantMcc ?? null,
          merchantKey: context?.merchantKey ?? null,
        })
    )
    .sort((a, b) => b.priority - a.priority);

  const merchantMcc = normalizeMcc(context?.merchantMcc ?? null);

  if (merchantMcc) {
    const mccMatch = sortedRules.find((rule) => {
      const ruleMcc = extractMccFromRuleCategory(rule.category);
      if (!ruleMcc || ruleMcc !== merchantMcc) return false;
      return supportsChannel(getRuleChannels(rule.channels), channel);
    });
    if (mccMatch) {
      return withConditionalOverride({
        category: mccMatch.category,
        channels: mccMatch.channels,
        rate: mccMatch.rate,
        pointValue: mccMatch.pointValue,
        capType: mccMatch.capType,
        capAmount: mccMatch.capAmount,
        priority: mccMatch.priority,
        source: 'db_category_channel',
        sourceRuleId: mccMatch.id,
        sourceVersion: null,
        sourceMerchantKey: null,
        assumptions: ['mcc_accelerator_match'],
      }, mccMatch.exclusions, { merchantCategory, channel, amount, merchantMcc, merchantKey: context?.merchantKey ?? null });
    }
  }

  // First, try to find category+channel match
  const categoryChannelMatch = sortedRules.find(
    (rule) =>
      rule.category === merchantCategory &&
      getRuleChannels(rule.channels).includes(channel)
  );

  if (categoryChannelMatch) {
    return withConditionalOverride({
      category: categoryChannelMatch.category,
      channels: categoryChannelMatch.channels,
      rate: categoryChannelMatch.rate,
      pointValue: categoryChannelMatch.pointValue,
      capType: categoryChannelMatch.capType,
      capAmount: categoryChannelMatch.capAmount,
      priority: categoryChannelMatch.priority,
      source: 'db_category_channel',
      sourceRuleId: categoryChannelMatch.id,
      sourceVersion: null,
      sourceMerchantKey: null,
      assumptions: ['category_channel_match'],
    }, categoryChannelMatch.exclusions, { merchantCategory, channel, amount, merchantMcc, merchantKey: context?.merchantKey ?? null });
  }

  // Next, try category rule with no explicit channel constraint.
  const categoryMatch = sortedRules.find(
    (rule) => {
      if (rule.category !== merchantCategory) return false;
      const channels = getRuleChannels(rule.channels);
      if (channels.length === 0) return true;
      return channels.includes('any');
    }
  );

  if (categoryMatch) {
    return withConditionalOverride({
      category: categoryMatch.category,
      channels: categoryMatch.channels,
      rate: categoryMatch.rate,
      pointValue: categoryMatch.pointValue,
      capType: categoryMatch.capType,
      capAmount: categoryMatch.capAmount,
      priority: categoryMatch.priority,
      source: 'db_category',
      sourceRuleId: categoryMatch.id,
      sourceVersion: null,
      sourceMerchantKey: null,
      assumptions: ['category_match_without_channel_constraint'],
    }, categoryMatch.exclusions, { merchantCategory, channel, amount, merchantMcc, merchantKey: context?.merchantKey ?? null });
  }

  // Finally, fall back to base rule
  const baseRule = sortedRules.find(
    (rule) =>
      (rule.category === 'base' || rule.category === 'all') &&
      supportsChannel(getRuleChannels(rule.channels), channel)
  );

  if (!baseRule) return null;
  return withConditionalOverride({
    category: baseRule.category,
    channels: baseRule.channels,
    rate: baseRule.rate,
    pointValue: baseRule.pointValue,
    capType: baseRule.capType,
    capAmount: baseRule.capAmount,
    priority: baseRule.priority,
    source: 'db_base',
    sourceRuleId: baseRule.id,
    sourceVersion: null,
    sourceMerchantKey: null,
    assumptions: ['base_rule_fallback'],
  }, baseRule.exclusions, { merchantCategory, channel, amount, merchantMcc, merchantKey: context?.merchantKey ?? null });
}

function findBestMerchantRule(
  rules: MerchantRewardMatrix[],
  channel: string
): RuleLike | null {
  const usable = rules
    .filter((rule) => typeof rule.rate === 'number' && Number.isFinite(rule.rate))
    .filter((rule) => canonicalChannel(rule.channel) === 'any' || canonicalChannel(rule.channel) === channel)
    .sort((a, b) => b.priority - a.priority);

  if (usable.length === 0) return null;

  const best = usable[0];
  return {
    category: `merchant:${best.merchantKey}`,
    channels: [best.channel],
    rate: best.rate as number,
    pointValue: best.pointValue ?? 1,
    capType: null,
    capAmount: null,
    priority: best.priority,
    source: 'merchant_matrix',
    sourceRuleId: best.id,
    sourceVersion: `matrix:${best.source}:${best.id}:${best.parseStatus}:${best.rate ?? 'na'}`,
    sourceMerchantKey: best.merchantKey,
    assumptions: ['matrix_rule_match'],
  };
}

function findBestCustomRule(
  rules: UserCustomRewardRule[],
  channel: string
): RuleLike | null {
  const usable = rules
    .filter((rule) => canonicalChannel(rule.channel) === 'any' || canonicalChannel(rule.channel) === channel)
    .sort((a, b) => Number(b.updatedAt) - Number(a.updatedAt));

  if (usable.length === 0) return null;
  const best = usable[0];

  return {
    category: `custom:${best.merchantKey}`,
    channels: [best.channel],
    rate: best.rate,
    pointValue: best.pointValue ?? 1,
    capType: best.capType ?? null,
    capAmount: best.capAmount ?? null,
    priority: 0,
    source: 'custom_fallback',
    sourceRuleId: best.id,
    sourceVersion: `custom:${best.id}:${Number(best.updatedAt)}`,
    sourceMerchantKey: best.merchantKey,
    assumptions: ['user_custom_fallback'],
  };
}

/**
 * Spend that counts towards this rule's cap. Merchant and category rules only consume their own
 * spend. Base and MCC rules use card-wide spend (the log has no MCC, so that errs on the high side).
 */
function eligibleCapUsage(
  snapshot: CardCapUsageSnapshot | undefined,
  rule: RuleLike
): CapPeriodUsage | undefined {
  if (rule.sourceMerchantKey && snapshot?.byMerchant) {
    const total: CapPeriodUsage = { monthly: 0, quarterly: 0, annual: 0 };
    for (const key of merchantKeyCandidates(rule.sourceMerchantKey)) {
      const usage = snapshot.byMerchant[key];
      if (!usage) continue;
      total.monthly += usage.monthly;
      total.quarterly += usage.quarterly;
      total.annual += usage.annual;
    }
    return total;
  }
  const cardWide = rule.category === 'base' || rule.category === 'all' || extractMccFromRuleCategory(rule.category);
  if (!cardWide && snapshot?.byCategory) return snapshot.byCategory[rule.category];
  return snapshot;
}

/**
 * Compute full reward breakdown from the selected rule
 */
function computeRewardBreakdown(
  rule: RuleLike,
  amount: number,
  allCardRules: RewardRule[],
  proximityResult: { proximity: number; progressPct: number; remaining: number; bonusValue: number; milestoneDescription: string | null },
  userCardId: number,
  capUsageByUserCardId?: Record<number, CardCapUsageSnapshot>,
  activePromoOffer?: {
    bonusRate: number;
    confidence: number;
    expiresAt: string;
    expiresInDays: number;
    reasons: string[];
  } | null
): RewardBreakdown {
  const promoBoostRate = activePromoOffer?.bonusRate && Number.isFinite(activePromoOffer.bonusRate)
    ? Math.max(0, Math.min(0.5, Math.round(activePromoOffer.bonusRate * 1000) / 1000))
    : 0;
  const effectiveRate = rule.rate + promoBoostRate;
  const normalizedCapType = normalizeCapType(rule.capType);
  const capAmount = typeof rule.capAmount === 'number' && rule.capAmount > 0 ? rule.capAmount : null;
  const hasTransactionCap = normalizedCapType === 'transaction' && capAmount !== null;
  const hasPeriodCap = (normalizedCapType === 'monthly' || normalizedCapType === 'quarterly' || normalizedCapType === 'annual') && capAmount !== null;
  const hasCapUsageSnapshot = Boolean(capUsageByUserCardId);
  const usageSnapshot = capUsageByUserCardId?.[userCardId];
  const periodUsage = hasPeriodCap && hasCapUsageSnapshot
    ? (eligibleCapUsage(usageSnapshot, rule)?.[normalizedCapType as CapPeriod] ?? 0)
    : null;
  const periodRemaining = hasPeriodCap && periodUsage !== null
    ? Math.max(0, capAmount - periodUsage)
    : null;

  const eligibleAmount = hasTransactionCap
    ? Math.min(amount, capAmount)
    : hasPeriodCap && periodRemaining !== null
      ? Math.min(amount, periodRemaining)
      : amount;
  const cashValue = eligibleAmount * effectiveRate;
  const nativeReward = cashValue / rule.pointValue;

  // Determine reward type based on pointValue
  let rewardType = 'cashback';
  if (rule.pointValue < 1) {
    rewardType = 'points';
  }

  // Get base rate from base rule
  const baseRule = allCardRules.find(
    (r) => r.category === 'base' || r.category === 'all'
  );
  const baseRate = baseRule?.rate || effectiveRate;
  const channelMultiplier = baseRate > 0 ? effectiveRate / baseRate : 1;

  // Determine if this is a category rate (not base)
  const categoryRate = rule.category !== 'base' && rule.category !== 'all' ? rule.rate : null;

  const projectedPeriodUsage = hasPeriodCap && periodUsage !== null
    ? Math.min(capAmount, periodUsage + amount)
    : null;
  const currentCapUsage = hasTransactionCap
    ? eligibleAmount
    : projectedPeriodUsage;
  const capped = (hasTransactionCap || hasPeriodCap) && capAmount !== null && eligibleAmount < amount;
  const isAtCap = hasTransactionCap
    ? capped
    : hasPeriodCap && capAmount !== null && projectedPeriodUsage !== null
      ? projectedPeriodUsage >= capAmount
      : false;
  const nearCap = hasTransactionCap
    ? !isAtCap && capAmount !== null && amount >= capAmount * 0.8
    : hasPeriodCap && capAmount !== null && projectedPeriodUsage !== null
      ? !isAtCap && projectedPeriodUsage >= capAmount * 0.8
      : false;

  return {
    baseRate,
    categoryRate,
    channelMultiplier,
    effectiveRate,
    rewardType,
    pointValue: rule.pointValue,
    nativeReward,
    cashValue,
    isNearCap: nearCap,
    isAtCap,
    capAmount,
    capType: normalizedCapType,
    currentCapUsage,
    promoBoostRate: promoBoostRate > 0 ? promoBoostRate : null,
    promoExpiresAt: promoBoostRate > 0 ? activePromoOffer?.expiresAt ?? null : null,
    promoExpiresInDays: promoBoostRate > 0 ? activePromoOffer?.expiresInDays ?? null : null,
    promoConfidence: promoBoostRate > 0 ? activePromoOffer?.confidence ?? null : null,
    // Phase 4: Milestone fields
    milestoneProximity: proximityResult.proximity,
    milestoneProgressPct: proximityResult.progressPct,
    milestoneRemaining: proximityResult.remaining,
    milestoneBonusValue: proximityResult.bonusValue,
    milestoneDescription: proximityResult.milestoneDescription,
  };
}
