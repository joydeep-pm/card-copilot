import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/db/client';
import { merchantRewardMatrix } from '@/db/schema';
import { merchantKeyCandidates, merchantKeyMatches } from '@/recommendation/merchantKey';

/**
 * Fetch scoreable merchant-mapped rewards for a merchant across card IDs.
 */
export async function getMerchantRewardMatrixForCards(
  cardDbIds: number[],
  merchantName: string
) {
  if (cardDbIds.length === 0) return [];

  const candidates = merchantKeyCandidates(merchantName);
  if (candidates.length === 0) return [];

  const rows = await db
    .select()
    .from(merchantRewardMatrix)
    .where(
      and(
        inArray(merchantRewardMatrix.cardId, cardDbIds),
        eq(merchantRewardMatrix.isScoreable, true)
      )
    );

  return rows.filter((row) => merchantKeyMatches(row.merchantKey, merchantName));
}
