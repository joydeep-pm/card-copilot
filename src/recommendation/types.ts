import type { MilestoneWithProgress } from '@/milestone/types';
import type { RuleProvenanceDescriptor } from '@/recommendation/ruleMetadata';
import type { TransactionLog } from '@/db/operations/transactions';
import type { CardCapUsageSnapshot } from '@/recommendation/capUsage';

// Type matching the return shape of getUserCards() from src/db/operations/userCards.ts
export interface UserCardWithDetails {
  id: number;
  userId: number;
  cardDbId: number | null;
  displayName: string;
  last4Digits: string | null;
  network: string;
  isActive: boolean;
  customRewards: any;
  createdAt: Date; // Drizzle returns Date objects for timestamp mode
  updatedAt: Date; // Drizzle returns Date objects for timestamp mode
  issuer: string | null;
  cardName: string | null;
  annualFee: number | null;
}

// Input to the recommendation engine
export interface RecommendationInput {
  merchantId?: number | null;
  merchantName?: string;
  merchantMcc?: string | number | null;
  merchantCategory: string; // e.g., "online_shopping", "dining"
  channel: string; // "online" | "offline" | "upi" | "app"
  amount: number; // Transaction amount in INR
  userCards: UserCardWithDetails[]; // From getUserCards() joined result
  milestones?: MilestoneWithProgress[]; // Optional - graceful fallback when undefined/empty
  capUsageByUserCardId?: Record<number, CardCapUsageSnapshot>; // Optional cap-usage snapshot keyed by userCardId
  transactions?: TransactionLog[]; // Logged spend, used to track issuer caps
  activePromoOffer?: {
    bonusRate: number;
    confidence: number;
    expiresAt: string;
    expiresInDays: number;
    reasons: string[];
  } | null;
}

export interface MissingRuleCard {
  userCardId: number;
  cardDbId: number | null;
  cardName: string;
  issuer: string | null;
  network: string;
}

export type RecommendationConfidenceBand = 'high' | 'medium' | 'low';

export interface RecommendationConfidence {
  score: number; // 0..1
  band: RecommendationConfidenceBand;
  reasons: string[];
}

export interface RecommendationExplainability {
  ruleSource: 'merchant_matrix' | 'db_category_channel' | 'db_category' | 'db_base' | 'custom_fallback' | 'issuer_terms';
  matchedCategory: string;
  matchedChannel: string;
  capApplied: boolean;
  assumptions: string[];
  ruleFingerprint?: string | null;
  ruleProvenance?: RuleProvenanceDescriptor | null;
}

// What each card's reward rules produce
export interface RewardBreakdown {
  baseRate: number; // Base reward rate (e.g., 0.01 for 1%)
  categoryRate: number | null; // Accelerated category rate if matched
  channelMultiplier: number; // Channel multiplier (default 1.0)
  effectiveRate: number; // Final computed rate
  rewardType: string; // "cashback" | "points" | "miles"
  pointValue: number; // Value of 1 point in INR
  nativeReward: number; // Points/miles earned (amount * effectiveRate / pointValue)
  cashValue: number; // INR value of reward (amount * effectiveRate)
  isNearCap: boolean; // Within 20% of cap
  isAtCap: boolean; // At or exceeded cap
  capAmount: number | null; // Cap value if applicable
  capType: string | null; // Cap period type
  currentCapUsage: number | null; // Current spend toward cap (null if no cap tracking yet -- Phase 4)
  promoBoostRate: number | null; // Additional limited-time promo boost applied to effective rate
  promoExpiresAt: string | null; // Promo expiry timestamp when promo boost is active
  promoExpiresInDays: number | null; // Days until promo expiry when promo boost is active
  promoConfidence: number | null; // Promo parser confidence for applied promo
  // Phase 4: Milestone fields
  milestoneProximity: number; // 0-1 scale (0 = no milestone)
  milestoneProgressPct: number; // 0-100 for display
  milestoneRemaining: number; // Amount remaining to threshold
  milestoneBonusValue: number; // Bonus value if achieved
  milestoneDescription: string | null; // e.g., "Spend ₹20,000 this quarter for 1,000 bonus points"
}

// A single card recommendation result
export interface CardRecommendation {
  userCardId: number;
  cardDbId: number;
  cardName: string;
  issuer: string;
  network: string;
  rank: number; // 1 = best
  reward: RewardBreakdown;
  explanation: string; // Short: "5% cashback on online shopping. Best rate in your wallet."
  expandedDetail: string; // Full: reward type, rate breakdown, cap status, comparison
  confidence: RecommendationConfidence;
  explainability: RecommendationExplainability;
}

// Full engine output
export interface RecommendationResult {
  recommendations: CardRecommendation[]; // Top 3, sorted by rank
  merchantName: string;
  merchantId?: number | null;
  merchantCategory: string;
  channel: string;
  amount: number;
  missingRuleCards: MissingRuleCard[];
}
