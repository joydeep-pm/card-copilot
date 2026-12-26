import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useDebounce } from 'use-debounce';
import { useUserCards } from './useUserCards';
import { getRewardRulesForCards } from '@/db/operations/rewardRules';
import { getMerchantRewardMatrixForCards } from '@/db/operations/merchantRewardMatrix';
import { getMilestonesForUserCards } from '@/db/operations/milestones';
import { getCustomRewardRulesForUserCards } from '@/db/operations/userCustomRewardRules';
import { getMilestoneSpendStatus, PERSONAL_GOAL } from '@/catalogue/milestoneSpend';
import { getRecommendations } from '@/recommendation/engine';
import { buildCapUsageByUserCardId } from '@/recommendation/capUsage';
import { normalizeMerchantKey } from '@/recommendation/merchantKey';
import { getDaysRemaining } from '@/milestone/periods';
import type { MissingRuleCard, RecommendationResult } from '@/recommendation/types';
import type { MilestoneWithProgress } from '@/milestone/types';
import { getTransactionHistory } from '@/db/operations/transactions';
import { getActivePromoOfferForMerchant } from '@/db/operations/merchantActivePromoOffer';
import { db } from '@/db/client';
import { userPreferences } from '@/db/schema';
import { eq, and } from 'drizzle-orm';
import { recordRuleVersionSnapshotForUser } from '@/db/operations/ruleVersionLifecycle';
import type { RuleVersionRegistryReport } from '@/recommendation/ruleVersionRegistry';
import {
  getIcoExperimentAssignmentsWithConfig,
  type ConfigAwareExperimentAssignments,
} from '@/experiments/assignment';
import {
  trackExperimentExposure,
  trackExperimentPrimarySuccess,
  trackExperimentSecondarySuccess,
} from '@/experiments/telemetryTracking';

interface DeadlineNudge {
  cardName: string;
  milestoneDescription: string;
  daysRemaining: number;
  merchantName?: string;
}

/**
 * Hook to get card recommendations for a merchant transaction
 * @param merchantId - Merchant database ID
 * @param merchantName - Merchant display name
 * @param merchantCategory - Merchant category (e.g., "online_shopping", "dining")
 * @param channel - Transaction channel ("online" | "offline" | "upi" | "app")
 * @param amount - Transaction amount in INR
 * @param userId - User ID
 * @param merchantMcc - Merchant-level MCC when explicitly known; null means unknown (never inferred)
 * @returns Recommendation results, loading state, hasNoCards flag, and deadline nudges
 */
export function useRecommendations(
  merchantId: number | null,
  merchantName: string | null,
  merchantCategory: string | null,
  channel: string | null,
  amount: number | null,
  userId: number,
  merchantMcc: string | null = null
) {
  const [debouncedAmount] = useDebounce(amount, 450);

  const experimentAssignments = useMemo<ConfigAwareExperimentAssignments>(() => {
    const assignments = getIcoExperimentAssignmentsWithConfig({
      userId,
      merchantId,
      merchantCategory,
    });
    // Emit telemetry for each assignment source (deduped per hook re-eval)
    for (const [key, assignment] of Object.entries(assignments)) {
      trackExperimentExposure({
        experimentKey: key,
        variant: assignment.variant,
        source: assignment.source,
        dedupeMs: 1000,
      });
    }
    return assignments;
  }, [userId, merchantId, merchantCategory]);

  // Get user's cards
  const { data: userCards = [], isLoading: cardsLoading } = useUserCards(userId);

  // Check if user has no cards
  const hasNoCards = userCards.length === 0;

  // Read milestone boost preference
  const { data: milestoneBoostEnabled = true } = useQuery({
    queryKey: ['userPreference', 'milestone_boost_enabled', userId],
    queryFn: async () => {
      const result = await db
        .select()
        .from(userPreferences)
        .where(
          and(
            eq(userPreferences.userId, userId),
            eq(userPreferences.key, 'milestone_boost_enabled')
          )
        )
        .limit(1);

      if (result.length === 0) return true; // Default enabled
      return result[0].value === 'true';
    },
  });

  // Fetch reward rules for user's cards and generate recommendations
  const recommendationsQuery = useQuery({
    queryKey: [
      'recommendations',
      userId,
      merchantId,
      merchantName,
      merchantCategory,
      channel,
      debouncedAmount,
      merchantMcc,
      milestoneBoostEnabled,
      userCards.map((card) => card.id).join(','),
    ],
    queryFn: async (): Promise<
      RecommendationResult & {
        deadlineNudges: DeadlineNudge[];
        missingRuleCards: MissingRuleCard[];
        ruleVersionRegistry: RuleVersionRegistryReport;
      }
    > => {
      // Extract card DB IDs (filter out null values)
      const cardDbIds = userCards
        .map((card) => card.cardDbId)
        .filter((id): id is number => id !== null);

      // Get user card IDs for milestone fetching
      const userCardIds = userCards.map((card) => card.id);
      const merchantKey = merchantName ? normalizeMerchantKey(merchantName) : '';

      const [rewardRules, merchantRules, customRules, txHistory, activePromoOffer] = await Promise.all([
        getRewardRulesForCards(cardDbIds),
        merchantName ? getMerchantRewardMatrixForCards(cardDbIds, merchantName) : Promise.resolve([]),
        merchantName ? getCustomRewardRulesForUserCards(userCardIds, merchantName) : Promise.resolve([]),
        getTransactionHistory(userId, Infinity),
        merchantKey ? getActivePromoOfferForMerchant(userId, merchantKey) : Promise.resolve(null),
      ]);
      const ruleVersionLifecycle = await recordRuleVersionSnapshotForUser({
        userId,
        cardDbIds,
        rewardRules,
      });
      // No logged spend means usage is unknown, not zero.
      const capUsageByUserCardId = txHistory.length > 0 ? buildCapUsageByUserCardId(txHistory) : undefined;

      // Fetch milestones if boost is enabled
      let milestones: MilestoneWithProgress[] = [];
      if (milestoneBoostEnabled) {
        milestones = await getMilestonesForUserCards(userCardIds);
      }

      // Call recommendation engine
      const result = getRecommendations(
        {
          merchantId,
          merchantName: merchantName || undefined,
          merchantMcc,
          merchantCategory: merchantCategory!,
          channel: channel!,
          amount: debouncedAmount!,
          userCards,
          milestones,
          capUsageByUserCardId,
          activePromoOffer,
          transactions: txHistory,
        },
        rewardRules,
        merchantRules,
        customRules
      );

      // Calculate deadline nudges (within 7 days)
      const deadlineNudges: DeadlineNudge[] = [];
      if (milestones.length > 0) {
        // Get card IDs from recommendations
        const recommendedUserCardIds = result.recommendations.map(r => r.userCardId);

        milestones.forEach((milestone) => {
          // Only check for milestones on recommended cards
          if (!recommendedUserCardIds.includes(milestone.userCardId)) return;
          if (milestone.isAchieved || milestone.periodUnknown) return;
          const card = userCards.find(c => c.id === milestone.userCardId);
          // Do not push spend towards a bank milestone it will not count for.
          if (
            milestone.bonusType !== PERSONAL_GOAL &&
            getMilestoneSpendStatus(card?.issuer ?? null, card?.cardName ?? null, merchantName ?? '') !== 'counts'
          ) return;

          const daysRemaining = getDaysRemaining(milestone.periodEnd);
          if (daysRemaining >= 0 && daysRemaining <= 7) {
            if (card) {
              deadlineNudges.push({
                cardName: card.displayName || card.cardName || 'Card',
                milestoneDescription: milestone.description,
                daysRemaining,
                merchantName: merchantName || undefined,
              });
            }
          }
        });
      }

      // ICO-35 foundation: controlled tie-break experimentation without changing primary urgency ordering.
      deadlineNudges.sort((a, b) => {
        if (a.daysRemaining !== b.daysRemaining) return a.daysRemaining - b.daysRemaining;
        const nudgeOrderVariant = experimentAssignments.milestone_nudge_order_v1?.variant;
        if (nudgeOrderVariant === 'urgency_then_merchant') {
          const merchantCompare = (a.merchantName ?? '').localeCompare(b.merchantName ?? '');
          if (merchantCompare !== 0) return merchantCompare;
        }
        return a.cardName.localeCompare(b.cardName);
      });

      const rankTieBreakVariant = experimentAssignments.recommendation_rank_tie_break_v1?.variant;
      if (rankTieBreakVariant && result.recommendations.length > 0) {
        trackExperimentPrimarySuccess({
          experimentKey: 'recommendation_rank_tie_break_v1',
          variant: rankTieBreakVariant,
          payload: {
            recommendationsCount: result.recommendations.length,
            merchantCategory: merchantCategory ?? undefined,
          },
          dedupeMs: 1200,
        });
      }

      const nudgeOrderVariant = experimentAssignments.milestone_nudge_order_v1?.variant;
      if (nudgeOrderVariant && deadlineNudges.length > 0) {
        trackExperimentSecondarySuccess({
          experimentKey: 'milestone_nudge_order_v1',
          variant: nudgeOrderVariant,
          payload: {
            deadlineNudgesCount: deadlineNudges.length,
          },
          dedupeMs: 1200,
        });
      }

      return {
        ...result,
        deadlineNudges,
        ruleVersionRegistry: ruleVersionLifecycle.report,
      };
    },
    enabled:
      merchantCategory !== null &&
      channel !== null &&
      debouncedAmount !== null &&
      debouncedAmount > 0 &&
      userCards.length > 0,
    staleTime: 0, // Always fresh - inputs change frequently
  });

  return {
    recommendations: recommendationsQuery.data?.recommendations || [],
    missingRuleCards: recommendationsQuery.data?.missingRuleCards || [],
    deadlineNudges: recommendationsQuery.data?.deadlineNudges || [],
    ruleVersionRegistry: recommendationsQuery.data?.ruleVersionRegistry ?? null,
    isLoading: cardsLoading || recommendationsQuery.isLoading,
    error: recommendationsQuery.error,
    hasNoCards,
    experimentAssignments,
  };
}
