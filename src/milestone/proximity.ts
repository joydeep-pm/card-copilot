/**
 * Milestone proximity calculation
 * Computes 0-1 proximity score based on progress, transaction impact, and bonus value
 */

import type { MilestoneWithProgress, MilestoneProximityResult } from './types';

/**
 * Calculate milestone proximity score for a card's milestones
 *
 * Proximity formula (3 components, each 0-1, summed and capped at 1.0):
 * - Component 1 - Progress (max 0.4): >=80% → 0.4, 50-80% → 0.2, <50% → 0
 * - Component 2 - Transaction impact (max 0.3): transaction >= 50% of remaining → 0.3, >= 25% → 0.15, else 0
 * - Component 3 - Bonus value (max 0.3): min(bonusValue / transactionAmount * 0.1, 0.3)
 *
 * Selection logic: Filter out achieved milestones, pick one with highest progress percentage.
 * If all achieved or empty, return zero result.
 *
 * @param milestones - Array of milestones with progress for the card
 * @param transactionAmount - Current transaction amount
 * @returns Proximity result with score and breakdown
 */
export function calculateMilestoneProximity(
  milestones: MilestoneWithProgress[],
  transactionAmount: number
): MilestoneProximityResult {
  // Graceful fallback for empty milestones
  if (milestones.length === 0) {
    return {
      proximity: 0,
      progressPct: 0,
      remaining: 0,
      bonusValue: 0,
      milestoneDescription: null,
    };
  }

  // Filter out achieved milestones
  const unachievedMilestones = milestones.filter((m) => !m.isAchieved);

  // If all achieved, return zero result
  if (unachievedMilestones.length === 0) {
    return {
      proximity: 0,
      progressPct: 0,
      remaining: 0,
      bonusValue: 0,
      milestoneDescription: null,
    };
  }

  // Pick milestone with highest progress percentage
  const selectedMilestone = unachievedMilestones.reduce((best, current) => {
    const currentProgress = (current.currentValue / current.thresholdValue) * 100;
    const bestProgress = (best.currentValue / best.thresholdValue) * 100;
    return currentProgress > bestProgress ? current : best;
  });

  // Calculate progress metrics
  const progressPct = Math.round((selectedMilestone.currentValue / selectedMilestone.thresholdValue) * 100);
  const remaining = selectedMilestone.thresholdValue - selectedMilestone.currentValue;
  const bonusValue = selectedMilestone.bonusValue;
  const milestoneDescription = selectedMilestone.description;

  // Component 1: Progress score (max 0.4)
  let progressScore = 0;
  if (progressPct >= 80) {
    progressScore = 0.4;
  } else if (progressPct >= 50) {
    progressScore = 0.2;
  } else {
    progressScore = 0;
  }

  // Component 2: Transaction impact score (max 0.3)
  let transactionImpactScore = 0;
  if (remaining > 0) {
    const impactPct = (transactionAmount / remaining) * 100;
    if (impactPct >= 50) {
      transactionImpactScore = 0.3;
    } else if (impactPct >= 25) {
      transactionImpactScore = 0.15;
    } else {
      transactionImpactScore = 0;
    }
  }

  // Component 3: Bonus value score (max 0.3)
  const bonusValueScore = Math.min((bonusValue / transactionAmount) * 0.1, 0.3);

  // Sum components and cap at 1.0
  const proximity = Math.min(progressScore + transactionImpactScore + bonusValueScore, 1.0);

  return {
    proximity,
    progressPct,
    remaining,
    bonusValue,
    milestoneDescription,
  };
}
