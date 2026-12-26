import { and, eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { userPreferences } from '@/db/schema';
import { queueSupabaseUserSync } from '@/remote/sync';

export async function getUserPreference(
  userId: number,
  key: string,
  fallback: string
): Promise<string> {
  const result = await db
    .select()
    .from(userPreferences)
    .where(and(eq(userPreferences.userId, userId), eq(userPreferences.key, key)))
    .limit(1);

  if (result.length === 0) return fallback;
  return result[0].value;
}

export async function setUserPreference(userId: number, key: string, value: string): Promise<void> {
  const existing = await db
    .select()
    .from(userPreferences)
    .where(and(eq(userPreferences.userId, userId), eq(userPreferences.key, key)))
    .limit(1);

  if (existing.length === 0) {
    await db.insert(userPreferences).values({ userId, key, value });
    queueSupabaseUserSync(userId);
    return;
  }

  await db
    .update(userPreferences)
    .set({ value })
    .where(eq(userPreferences.id, existing[0].id));
  queueSupabaseUserSync(userId);
}

export async function clearUserPreference(userId: number, key: string): Promise<void> {
  await db
    .delete(userPreferences)
    .where(and(eq(userPreferences.userId, userId), eq(userPreferences.key, key)));
  queueSupabaseUserSync(userId);
}
