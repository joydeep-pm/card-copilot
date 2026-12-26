import { db } from '@/db/client';
import { userPreferences, merchants } from '@/db/schema';
import { eq, and, like, inArray } from 'drizzle-orm';
import type { Merchant } from '@/db/schema';
import { queueSupabaseUserSync } from '@/remote/sync';

/**
 * Add a merchant to user's favorites
 */
export async function addFavorite(userId: number, merchantId: number): Promise<void> {
  const key = `favorite_merchant_${merchantId}`;

  // Check if already exists
  const existing = await db
    .select()
    .from(userPreferences)
    .where(and(eq(userPreferences.userId, userId), eq(userPreferences.key, key)))
    .limit(1);

  if (existing.length === 0) {
    await db.insert(userPreferences).values({
      userId,
      key,
      value: merchantId.toString(),
    });
    queueSupabaseUserSync(userId);
  }
}

/**
 * Remove a merchant from user's favorites
 */
export async function removeFavorite(userId: number, merchantId: number): Promise<void> {
  const key = `favorite_merchant_${merchantId}`;
  await db
    .delete(userPreferences)
    .where(and(eq(userPreferences.userId, userId), eq(userPreferences.key, key)));
  queueSupabaseUserSync(userId);
}

/**
 * Get all favorited merchants for a user
 */
export async function getFavorites(userId: number): Promise<Merchant[]> {
  // Get all favorite preferences
  const favoritePrefs = await db
    .select()
    .from(userPreferences)
    .where(
      and(
        eq(userPreferences.userId, userId),
        like(userPreferences.key, 'favorite_merchant_%')
      )
    );

  if (favoritePrefs.length === 0) {
    return [];
  }

  // Extract merchant IDs
  const merchantIds = favoritePrefs.map((pref) => parseInt(pref.value, 10));

  // Fetch merchant details
  const favoriteMerchants = await db
    .select()
    .from(merchants)
    .where(inArray(merchants.id, merchantIds));

  return favoriteMerchants;
}

/**
 * Check if a merchant is favorited by user
 */
export async function isFavorite(userId: number, merchantId: number): Promise<boolean> {
  const key = `favorite_merchant_${merchantId}`;
  const result = await db
    .select()
    .from(userPreferences)
    .where(and(eq(userPreferences.userId, userId), eq(userPreferences.key, key)))
    .limit(1);

  return result.length > 0;
}

/**
 * Recent merchant entry type
 */
interface RecentEntry {
  merchantId: number;
  timestamp: number;
}

/**
 * Add a merchant to user's recents
 * Keeps last 10 recents, with most recent first (deduplicates by merchantId)
 */
export async function addRecent(userId: number, merchantId: number): Promise<void> {
  const key = 'recent_merchants';

  // Get current recents
  const existing = await db
    .select()
    .from(userPreferences)
    .where(and(eq(userPreferences.userId, userId), eq(userPreferences.key, key)))
    .limit(1);

  let recents: RecentEntry[] = [];
  if (existing.length > 0) {
    try {
      recents = JSON.parse(existing[0].value);
    } catch (error) {
      console.error('Failed to parse recents JSON:', error);
      recents = [];
    }
  }

  // Remove duplicate if exists
  recents = recents.filter((entry) => entry.merchantId !== merchantId);

  // Prepend new entry
  recents.unshift({
    merchantId,
    timestamp: Date.now(),
  });

  // Cap at 10
  recents = recents.slice(0, 10);

  // Save back
  const recentsJson = JSON.stringify(recents);
  if (existing.length > 0) {
    await db
      .update(userPreferences)
      .set({ value: recentsJson })
      .where(and(eq(userPreferences.userId, userId), eq(userPreferences.key, key)));
  } else {
    await db.insert(userPreferences).values({
      userId,
      key,
      value: recentsJson,
    });
  }
  queueSupabaseUserSync(userId);
}

/**
 * Get recent merchants for a user (sorted by most recent first)
 */
export async function getRecents(userId: number): Promise<Merchant[]> {
  const key = 'recent_merchants';

  const result = await db
    .select()
    .from(userPreferences)
    .where(and(eq(userPreferences.userId, userId), eq(userPreferences.key, key)))
    .limit(1);

  if (result.length === 0) {
    return [];
  }

  let recents: RecentEntry[] = [];
  try {
    recents = JSON.parse(result[0].value);
  } catch (error) {
    console.error('Failed to parse recents JSON:', error);
    return [];
  }

  if (recents.length === 0) {
    return [];
  }

  // Extract merchant IDs (already sorted by timestamp descending)
  const merchantIds = recents.map((entry) => entry.merchantId);

  // Fetch merchant details
  const recentMerchants = await db
    .select()
    .from(merchants)
    .where(inArray(merchants.id, merchantIds));

  // Re-sort to match recents order (since SQL might return in different order)
  const merchantMap = new Map(recentMerchants.map((m) => [m.id, m]));
  const sortedMerchants = merchantIds
    .map((id) => merchantMap.get(id))
    .filter((m): m is Merchant => m !== undefined);

  return sortedMerchants;
}

/**
 * Clear all recent merchants for a user.
 */
export async function clearRecents(userId: number): Promise<void> {
  const key = 'recent_merchants';
  await db
    .delete(userPreferences)
    .where(and(eq(userPreferences.userId, userId), eq(userPreferences.key, key)));
  queueSupabaseUserSync(userId);
}
