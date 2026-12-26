import type {
  RecommendationInput,
  RecommendationResult,
  CardRecommendation,
  MissingRuleCard,
  RecommendationConfidence,
  RecommendationConfidenceBand,
  RecommendationExplainability,
} from './types';
import type { MerchantRewardMatrix, RewardRule, UserCustomRewardRule } from '@/db/schema';
import { generateExplanation, generateExpandedDetail } from './explainer';
import { scoreCard, type ScoredCard } from './scorer';
import { normalizeMerchantKey } from './merchantKey';
import { buildRuleProvenanceDescriptor, buildRuleVersionFingerprint } from './ruleMetadata';

function confidenceBandFromScore(score: number): RecommendationConfidenceBand {
  if (score >= 0.8) return 'high';
  if (score >= 0.6) return 'medium';
  return 'low';
}

/** Highest score without both an issuer source and a confirmed merchant type. Stays below the "high" band. */
const MAX_UNVERIFIED_CONFIDENCE = 0.75;

function buildConfidence(card: ScoredCard): RecommendationConfidence {
  let score = 0.55;
  const reasons: string[] = [];

  if (card.ruleSource === 'issuer_terms') {
    score += 0.2;
    reasons.push('published bank terms applied');
  } else if (card.ruleSource === 'merchant_matrix') {
    score += 0.25;
    reasons.push('merchant-specific rule matched');
  } else if (card.ruleSource === 'db_category_channel') {
    score += 0.2;
    reasons.push('category and channel rule matched');
  } else if (card.ruleSource === 'db_category') {
    score += 0.12;
    reasons.push('category rule matched');
  } else if (card.ruleSource === 'db_base') {
    score += 0.05;
    reasons.push('base rule fallback used');
  } else {
    score += 0.05;
    reasons.push('rate you saved');
  }

  if (card.reward.categoryRate !== null) {
    score += 0.05;
    reasons.push('accelerated category reward available');
  }

  if ((card.reward.promoBoostRate ?? 0) > 0) {
    score += 0.03;
    reasons.push('promo_detected');
  }

  if (card.reward.isAtCap) {
    score -= 0.15;
    reasons.push('transaction cap reduced reward');
  } else if (card.reward.isNearCap) {
    score -= 0.05;
    reasons.push('near cap threshold');
  }

  if (card.assumptions.includes('issuer_cap_reached')) {
    score -= 0.15;
    reasons.push('reward cap reached');
  }
  if (card.assumptions.includes('cap_usage_unknown')) {
    score -= 0.15;
    reasons.push('cap usage unknown');
  }
  if (card.assumptions.includes('issuer_terms_unverified')) {
    score = Math.min(score, MAX_UNVERIFIED_CONFIDENCE);
    reasons.push('issuer terms not verified');
  }
  if (card.assumptions.includes('merchant_type_inferred')) {
    score = Math.min(score, MAX_UNVERIFIED_CONFIDENCE);
    reasons.push('merchant type assumed');
  }
  const normalized = Math.max(0.05, Math.min(0.99, Math.round(score * 100) / 100));
  return {
    score: normalized,
    band: confidenceBandFromScore(normalized),
    reasons,
  };
}

function buildExplainability(
  card: ScoredCard,
  dbRuleFingerprintByCardId: Map<number, string>
): RecommendationExplainability {
  const source = card.ruleSource === 'merchant_matrix'
    ? 'merchant_matrix'
    : card.ruleSource === 'custom_fallback'
      ? 'custom_rule'
      : card.ruleSource === 'issuer_terms'
        ? 'issuer_terms'
        : 'db_rule';

  const dbFingerprint = dbRuleFingerprintByCardId.get(card.cardDbId) ?? null;
  const ruleFingerprint = card.sourceVersion ?? dbFingerprint;
  const ruleProvenance = buildRuleProvenanceDescriptor({
    source,
    cardId: card.cardDbId,
    merchantKey: card.sourceMerchantKey ?? null,
    ruleId: card.sourceRuleId ?? null,
    ruleFingerprint,
    notes: card.assumptions,
  });

  return {
    ruleSource: card.ruleSource,
    matchedCategory: card.matchedCategory,
    matchedChannel: card.matchedChannel,
    capApplied: card.reward.isAtCap,
    assumptions: card.assumptions,
    ruleFingerprint,
    ruleProvenance,
  };
}

/**
 * Core recommendation engine - ranks user's cards by reward value
 * Pure function - no database calls, fully testable with mock data
 */
export function getRecommendations(
  input: RecommendationInput,
  rewardRules: RewardRule[],
  merchantRules: MerchantRewardMatrix[] = [],
  customRules: UserCustomRewardRule[] = []
): RecommendationResult {
  const {
    merchantId,
    merchantName = '',
    merchantMcc = null,
    merchantCategory,
    channel,
    amount,
    userCards,
    milestones = [],
    capUsageByUserCardId,
    activePromoOffer,
    transactions,
  } = input;
  const merchantKey = merchantName ? normalizeMerchantKey(merchantName) : null;

  // Score each card
  const scoredCards: ScoredCard[] = [];
  const missingRuleCards: MissingRuleCard[] = [];

  for (const card of userCards) {
    const rulesForCard = card.cardDbId
      ? merchantRules.filter((rule) => rule.cardId === card.cardDbId)
      : [];
    const customForCard = customRules.filter((rule) => rule.userCardId === card.id);

    const scored = scoreCard(
      card,
      merchantCategory,
      channel,
      amount,
      rewardRules,
      milestones,
      rulesForCard,
      customForCard,
      { merchantName, merchantMcc, merchantKey, capUsageByUserCardId, activePromoOffer, transactions }
    );

    if (scored) {
      scoredCards.push(scored);
      continue;
    }

    missingRuleCards.push({
      userCardId: card.id,
      cardDbId: card.cardDbId,
      cardName: card.cardName || card.displayName,
      issuer: card.issuer,
      network: card.network,
    });
  }

  // Sort by score (descending), then by base rate (descending), then alphabetically by card name
  scoredCards.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    if (b.reward.baseRate !== a.reward.baseRate) {
      return b.reward.baseRate - a.reward.baseRate;
    }
    return a.cardName.localeCompare(b.cardName);
  });

  // Take top 3
  const topCards = scoredCards.slice(0, 3);
  const dbRuleFingerprintByCardId = new Map<number, string>();

  for (const scored of topCards) {
    if (dbRuleFingerprintByCardId.has(scored.cardDbId)) continue;
    const { fingerprint } = buildRuleVersionFingerprint(scored.cardDbId, rewardRules);
    dbRuleFingerprintByCardId.set(scored.cardDbId, fingerprint);
  }

  // Generate recommendations with explanations
  const recommendations: CardRecommendation[] = topCards.map((scored, index) => ({
    userCardId: scored.userCardId,
    cardDbId: scored.cardDbId,
    cardName: scored.cardName,
    issuer: scored.issuer,
    network: scored.network,
    rank: index + 1,
    reward: scored.reward,
    explanation: generateExplanation(
      scored,
      merchantCategory,
      channel,
      index === 0 ? null : topCards[0]
    ),
    expandedDetail: generateExpandedDetail(
      scored,
      merchantCategory,
      channel,
      topCards
    ),
    confidence: buildConfidence(scored),
    explainability: buildExplainability(scored, dbRuleFingerprintByCardId),
  }));

  return {
    recommendations,
    merchantName,
    merchantId,
    merchantCategory,
    channel,
    amount,
    missingRuleCards,
  };
}
