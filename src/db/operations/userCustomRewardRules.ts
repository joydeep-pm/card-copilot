import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { userCards, userCustomRewardRules } from '@/db/schema';
import { merchantKeyCandidates, normalizeMerchantKey } from '@/recommendation/merchantKey';
import { queueSupabaseUserSync } from '@/remote/sync';

export interface UpsertCustomRewardRuleInput {
  userCardId: number;
  merchantName: string;
  channel?: string | null;
  rate: number; // decimal (0.03 for 3%)
  pointValue?: number;
  capType?: string | null;
  capAmount?: number | null;
  notes?: string | null;
}

/**
 * Fetch custom fallback rules for selected merchant across user cards.
 */
export async function getCustomRewardRulesForUserCards(
  userCardIds: number[],
  merchantName: string
) {
  if (userCardIds.length === 0) return [];

  const candidates = merchantKeyCandidates(merchantName);
  if (candidates.length === 0) return [];

  return db
    .select()
    .from(userCustomRewardRules)
    .where(
      and(
        inArray(userCustomRewardRules.userCardId, userCardIds),
        inArray(userCustomRewardRules.merchantKey, candidates)
      )
    );
}

/** Remove every rate saved for a card at a merchant, returning it to the shipped rates. */
export async function deleteUserCustomRewardRules(userCardId: number, merchantName: string) {
  await db
    .delete(userCustomRewardRules)
    .where(
      and(
        eq(userCustomRewardRules.userCardId, userCardId),
        inArray(userCustomRewardRules.merchantKey, merchantKeyCandidates(merchantName))
      )
    );
  const [cardRow] = await db
    .select({ userId: userCards.userId })
    .from(userCards)
    .where(eq(userCards.id, userCardId))
    .limit(1);
  if (cardRow) queueSupabaseUserSync(cardRow.userId);
}

/**
 * Upsert a custom fallback rule for a specific user card + merchant + channel.
 */
export async function upsertUserCustomRewardRule(input: UpsertCustomRewardRuleInput) {
  const channel = (input.channel ?? 'any').toLowerCase();
  const merchantKey = normalizeMerchantKey(input.merchantName);

  if (!merchantKey) {
    throw new Error('Merchant name is required');
  }

  const [saved] = await db
    .insert(userCustomRewardRules)
    .values({
      userCardId: input.userCardId,
      merchantKey,
      merchantLabel: input.merchantName,
      channel,
      rate: input.rate,
      pointValue: input.pointValue ?? 1,
      capType: input.capType ?? null,
      capAmount: input.capAmount ?? null,
      notes: input.notes ?? null,
    })
    .onConflictDoUpdate({
      target: [
        userCustomRewardRules.userCardId,
        userCustomRewardRules.merchantKey,
        userCustomRewardRules.channel,
      ],
      set: {
        rate: input.rate,
        pointValue: input.pointValue ?? 1,
        capType: input.capType ?? null,
        capAmount: input.capAmount ?? null,
        notes: input.notes ?? null,
        merchantLabel: input.merchantName,
        updatedAt: sql`(unixepoch())`,
      },
    })
    .returning();

  const [cardRow] = await db
    .select({ userId: userCards.userId })
    .from(userCards)
    .where(eq(userCards.id, input.userCardId))
    .limit(1);

  if (cardRow) {
    queueSupabaseUserSync(cardRow.userId);
  }

  return saved;
}
