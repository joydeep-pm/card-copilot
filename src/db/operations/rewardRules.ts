import { db } from '@/db/client';
import { rewardRules } from '@/db/schema';
import { inArray, eq } from 'drizzle-orm';
import type { RewardRule } from '@/db/schema';

/**
 * Fetch reward rules for multiple cards
 * @param cardDbIds - Array of card database IDs
 * @returns Array of reward rules for all specified cards
 */
export async function getRewardRulesForCards(
  cardDbIds: number[]
): Promise<RewardRule[]> {
  if (cardDbIds.length === 0) {
    return [];
  }

  return await db
    .select()
    .from(rewardRules)
    .where(inArray(rewardRules.cardId, cardDbIds));
}

/**
 * Fetch reward rules for a single card
 * @param cardDbId - Card database ID
 * @returns Array of reward rules for the specified card
 */
export async function getRewardRulesForCard(
  cardDbId: number
): Promise<RewardRule[]> {
  return await db
    .select()
    .from(rewardRules)
    .where(eq(rewardRules.cardId, cardDbId));
}
