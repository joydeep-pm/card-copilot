import { and, eq, inArray } from 'drizzle-orm';
import { findPilotTerms } from '@/catalogue/pilotTerms';
import { db } from '@/db/client';
import { cardDatabase, milestoneDefinitions, milestoneState, userCards, userPreferences } from '@/db/schema';
import {
  followsCardYear,
  getCardYear,
  isAnniversary,
  selectLiveMilestones,
  type CardAnniversary,
  type CardYearSetting,
} from '@/milestone/cardYear';
import { queueSupabaseUserSync } from '@/remote/sync';

const preferenceKey = (userCardId: number) => `card_anniversary_v1:${userCardId}`;

type Reader = Pick<typeof db, 'select'>;

export function readCardYearSettings(reader: Reader, userCardIds: number[]): Map<number, CardYearSetting> {
  const settings = new Map<number, CardYearSetting>();
  if (userCardIds.length === 0) return settings;
  const cards = reader
    .select({ id: userCards.id, issuer: cardDatabase.issuer, cardName: cardDatabase.cardName })
    .from(userCards)
    .innerJoin(cardDatabase, eq(userCards.cardDbId, cardDatabase.id))
    .where(inArray(userCards.id, userCardIds))
    .all()
    .filter((card) => findPilotTerms(card.issuer, card.cardName)?.milestonesFollowCardYear);
  if (cards.length === 0) return settings;

  const saved = new Map(
    reader
      .select({ key: userPreferences.key, value: userPreferences.value })
      .from(userPreferences)
      .where(inArray(userPreferences.key, cards.map((card) => preferenceKey(card.id))))
      .all()
      .map((row) => [row.key, row.value])
  );
  for (const { id } of cards) {
    const value = saved.get(preferenceKey(id));
    settings.set(id, value && isAnniversary(value) ? value : null);
  }
  return settings;
}

export async function getCardYearSettings(userCardIds: number[]): Promise<Map<number, CardYearSetting>> {
  return readCardYearSettings(db, userCardIds);
}

/** Saves the card's issue date and moves the milestones running now, with their progress, to that card year. */
export async function setCardAnniversary(
  userCardId: number,
  anniversary: CardAnniversary,
  now: Date = new Date()
): Promise<void> {
  if (!isAnniversary(anniversary)) throw new Error('Not a valid day and month');

  const userId = db.transaction((tx) => {
    const settings = readCardYearSettings(tx, [userCardId]);
    const [card] = tx.select({ userId: userCards.userId }).from(userCards).where(eq(userCards.id, userCardId)).all();
    if (!card || !settings.has(userCardId)) throw new Error('This card does not use a card year');

    const rows = tx
      .select({
        id: milestoneState.id,
        userCardId: milestoneState.userCardId,
        milestoneDefId: milestoneState.milestoneDefId,
        period: milestoneState.period,
        periodStart: milestoneState.periodStart,
        periodType: milestoneDefinitions.period,
        bonusType: milestoneDefinitions.bonusType,
      })
      .from(milestoneState)
      .innerJoin(milestoneDefinitions, eq(milestoneState.milestoneDefId, milestoneDefinitions.id))
      .where(eq(milestoneState.userCardId, userCardId))
      .all();
    const next = getCardYear(anniversary, now);
    for (const row of selectLiveMilestones(rows, settings, now)) {
      if (!followsCardYear(row.periodType, row.bonusType, anniversary)) continue;
      tx.update(milestoneState).set(next).where(eq(milestoneState.id, row.id)).run();
    }

    const key = preferenceKey(userCardId);
    const mine = and(eq(userPreferences.userId, card.userId), eq(userPreferences.key, key));
    const [existing] = tx.select({ id: userPreferences.id }).from(userPreferences).where(mine).all();
    if (existing) tx.update(userPreferences).set({ value: anniversary }).where(mine).run();
    else tx.insert(userPreferences).values({ userId: card.userId, key, value: anniversary }).run();
    return card.userId;
  }, { behavior: 'immediate' });

  queueSupabaseUserSync(userId);
}
