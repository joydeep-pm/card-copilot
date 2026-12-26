import type { ScoredCard } from './scorer';

function formatPromoExpiry(expiresAt: string | null | undefined): string | null {
  if (!expiresAt) return null;
  const parsed = new Date(expiresAt);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

/**
 * Generate concise explanation for a recommendation
 * Direct & concise - "5% cashback on online shopping. Best rate in your wallet."
 */
export function generateExplanation(
  card: ScoredCard,
  merchantCategory: string,
  channel: string,
  bestCard: ScoredCard | null
): string {
  const { reward } = card;
  const ratePercent = (reward.effectiveRate * 100).toFixed(1);
  const isPoints = reward.rewardType !== 'cashback';

  if (card.assumptions.includes('issuer_excludes_spend')) {
    return 'The bank gives no reward on this kind of spend.';
  }

  // Build rate display
  let rateDisplay: string;
  if (isPoints) {
    const pointsPer100 = (reward.effectiveRate / reward.pointValue) * 100;
    const cashbackEquivalent = (reward.effectiveRate * 100).toFixed(1);
    rateDisplay = `${pointsPer100.toFixed(0)} ${reward.rewardType}/₹100 (~${cashbackEquivalent}% value)`;
  } else {
    rateDisplay = `${ratePercent}% cashback`;
  }

  // Build category context
  const categoryName = merchantCategory.replace(/_/g, ' ');

  // Position text
  let positionText: string;
  if (bestCard === null) {
    positionText = 'Best rate in your wallet.';
  } else {
    positionText = '2nd best option.';
  }

  // Milestone nudge (if applicable)
  let milestoneNudge = '';
  if (reward.milestoneProximity > 0 && reward.milestoneDescription) {
    const remaining = reward.milestoneRemaining;
    milestoneNudge = ` ${(remaining / 1000).toFixed(0)}k away from ${reward.milestoneProgressPct >= 80 ? 'quarterly' : 'milestone'} bonus!`;
  }

  let promoNudge = '';
  if ((reward.promoBoostRate ?? 0) > 0) {
    const boostPct = ((reward.promoBoostRate ?? 0) * 100).toFixed(1);
    const expiry = formatPromoExpiry(reward.promoExpiresAt);
    promoNudge = expiry ? ` Promo +${boostPct}% until ${expiry}.` : ` Promo +${boostPct}% active.`;
  }

  return `${rateDisplay} on ${categoryName}. ${positionText}${milestoneNudge}${promoNudge}`;
}

/**
 * Generate expanded detail with full breakdown
 * Includes: reward type clarity, rate breakdown, cap status, comparison
 */
export function generateExpandedDetail(
  card: ScoredCard,
  merchantCategory: string,
  channel: string,
  allRecommendations: ScoredCard[]
): string {
  const { reward } = card;
  const isPoints = reward.rewardType !== 'cashback';

  if (card.assumptions.includes('issuer_excludes_spend')) {
    return 'The bank\'s published terms give no reward on this kind of spend.';
  }

  // Section 1: Reward type clarity
  let rewardTypeSection: string;
  if (isPoints) {
    const pointsPer100 = (reward.effectiveRate / reward.pointValue) * 100;
    const cashbackEquivalent = (reward.effectiveRate * 100).toFixed(1);
    rewardTypeSection = `Earns ${pointsPer100.toFixed(0)} ${reward.rewardType} per ₹100 spent (valued at ₹${reward.pointValue.toFixed(2)} each, ~${cashbackEquivalent}% effective value).`;
  } else {
    const ratePercent = (reward.effectiveRate * 100).toFixed(1);
    rewardTypeSection = `Earns ${ratePercent}% cashback on this transaction.`;
  }

  // Section 2: Rate breakdown
  let rateBreakdownSection = '';
  if (reward.categoryRate !== null) {
    const categoryPercent = (reward.categoryRate * 100).toFixed(1);
    const basePercent = (reward.baseRate * 100).toFixed(1);
    const categoryName = merchantCategory.replace(/_/g, ' ');
    rateBreakdownSection = ` Accelerated category rate: ${categoryPercent}% for ${categoryName} (base rate: ${basePercent}%).`;
  } else {
    const basePercent = (reward.baseRate * 100).toFixed(1);
    rateBreakdownSection = ` Using base rate of ${basePercent}%.`;
  }

  // Section 3: Cap status
  let capStatusSection = '';
  if ((reward.isNearCap || reward.isAtCap) && reward.capAmount !== null && reward.capType !== null) {
    capStatusSection = ` Cap status: ${reward.capType} cap ₹${reward.capAmount.toLocaleString('en-IN')}.`;
  }

  // Section 3.1: Promo status
  let promoStatusSection = '';
  if ((reward.promoBoostRate ?? 0) > 0) {
    const boostPct = ((reward.promoBoostRate ?? 0) * 100).toFixed(1);
    const expiry = formatPromoExpiry(reward.promoExpiresAt);
    promoStatusSection = expiry
      ? ` Promo boost: +${boostPct}% (expires ${expiry}).`
      : ` Promo boost: +${boostPct}% active.`;
  }

  // Section 4: Comparison
  let comparisonSection = '';
  const cardIndex = allRecommendations.findIndex((c) => c.userCardId === card.userCardId);
  if (cardIndex > 0) {
    const bestCard = allRecommendations[0];
    const bestRate = (bestCard.reward.effectiveRate * 100).toFixed(1);
    const diff = (bestCard.reward.effectiveRate - reward.effectiveRate) * 100;
    comparisonSection = ` The top card (${bestCard.cardName}) offers ${bestRate}% (${diff.toFixed(1)}% more).`;
  }

  // Section 4.1: Explainability source trace
  const sourceLabelMap: Record<ScoredCard['ruleSource'], string> = {
    merchant_matrix: 'merchant-specific matrix rule',
    db_category_channel: 'category + channel rule',
    db_category: 'category rule',
    db_base: 'base reward rule',
    custom_fallback: 'rate you saved',
    issuer_terms: 'published bank terms',
  };
  const sourceSection = ` Rule source: ${sourceLabelMap[card.ruleSource]}.`;

  // Section 5: Milestone context (if applicable)
  let milestoneSection = '';
  if (reward.milestoneProximity > 0 && reward.milestoneDescription) {
    const progressDisplay = `${reward.milestoneProgressPct}%`;
    const remainingDisplay = `₹${reward.milestoneRemaining.toLocaleString('en-IN')}`;
    const bonusDisplay = reward.milestoneBonusValue.toLocaleString('en-IN');
    const currentDisplay = `₹${(reward.milestoneRemaining / (100 - reward.milestoneProgressPct) * reward.milestoneProgressPct).toLocaleString('en-IN')}`;
    milestoneSection = ` Milestone: ${reward.milestoneDescription}. Progress: ${progressDisplay} (${currentDisplay}/₹${(reward.milestoneRemaining + (reward.milestoneRemaining / (100 - reward.milestoneProgressPct) * reward.milestoneProgressPct)).toLocaleString('en-IN')}). ${remainingDisplay} more to earn ${bonusDisplay} bonus points.`;
  }

  return rewardTypeSection + rateBreakdownSection + capStatusSection + promoStatusSection + comparisonSection + sourceSection + milestoneSection;
}
