/**
 * Scoring configuration for recommendation engine
 * Phase 4 - Configurable weights for composite scoring
 */

/**
 * Scoring weights for composite score calculation
 * Composite score = (normalized reward rate * rewardRate) + (milestone proximity * milestoneProximity)
 */
export const SCORING_WEIGHTS = {
  rewardRate: 0.6, // 60% weight for reward rate component
  milestoneProximity: 0.4, // 40% weight for milestone proximity component
};

/**
 * Maximum expected reward rate for normalization
 * Used to normalize reward rates to 0-1 scale
 * 20% is a reasonable upper bound for premium card categories
 */
export const MAX_EXPECTED_REWARD_RATE = 0.20; // 20%
