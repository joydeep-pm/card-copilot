/**
 * Milestone types for Phase 4 - Milestone Enhancement
 * These bridge milestoneState + milestoneDefinitions from schema.ts
 */

export type PeriodType = 'monthly' | 'quarterly' | 'annual';

export interface Period {
  period: string; // e.g., "2026-Q1", "2026-02", "2026"
  periodStart: Date;
  periodEnd: Date;
}

/**
 * Combined type with milestoneState fields + joined definition
 * This is what we get from DB join of milestoneState + milestoneDefinitions
 */
export interface MilestoneWithProgress {
  // From milestoneState
  id: number;
  userCardId: number;
  milestoneDefId: number;
  period: string;
  periodStart: Date;
  periodEnd: Date;
  currentValue: number;
  thresholdValue: number;
  isAchieved: boolean;
  lastUpdated: Date;
  /** The bank counts from a card date the user has not given, so the start and end are not known. */
  periodUnknown?: boolean;

  // From milestoneDefinitions (joined)
  type: string; // spend_threshold, transaction_count, category_spend
  threshold: number;
  bonusType: string; // cashback, points, voucher
  bonusValue: number;
  periodType: PeriodType;
  description: string;
  cardId: number;
}

/**
 * Result of milestone proximity calculation
 */
export interface MilestoneProximityResult {
  proximity: number; // 0-1 scale (0 = no milestone, 1 = max proximity)
  progressPct: number; // 0-100 for display
  remaining: number; // amount remaining to threshold
  bonusValue: number; // bonus value if achieved
  milestoneDescription: string | null; // e.g., "Spend ₹20,000 this quarter for 1,000 bonus points"
}
