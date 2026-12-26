import { db } from '@/db/client';
import { users } from '@/db/schema';
import { eq, sql } from 'drizzle-orm';
import { queueSupabaseUserSync } from '@/remote/sync';

/**
 * Update user profile fields (displayName, mobileNumber, monthlySpend)
 * @param userId - Database user ID
 * @param profile - Fields to update
 * @returns Updated user row
 */
export async function updateUserProfile(
  userId: number,
  profile: {
    displayName?: string;
    mobileNumber?: string | null;
    monthlySpend?: string;
  }
) {
  const [updated] = await db
    .update(users)
    .set({
      ...profile,
      updatedAt: sql`(unixepoch())`,
    })
    .where(eq(users.id, userId))
    .returning();

  queueSupabaseUserSync(userId);
  return updated;
}

/**
 * Get user profile row by database user ID.
 */
export async function getUserProfile(userId: number) {
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  return user ?? null;
}
