import { db } from '@/db/client';
import { milestoneState, milestoneDefinitions, userCards } from '@/db/schema';
import { eq, inArray, and, desc } from 'drizzle-orm';
import { getCardYearSettings, readCardYearSettings } from '@/db/operations/cardAnniversary';
import { getMilestonePeriod, selectLiveMilestones } from '@/milestone/cardYear';
import { getCurrentPeriod } from '@/milestone/periods';
import type { MilestoneWithProgress, PeriodType } from '@/milestone/types';
import type { MilestoneDefinition, MilestoneState } from '@/db/schema';
import { queueSupabaseUserSync } from '@/remote/sync';
import { buildMilestoneForecasts } from '@/milestone/forecast';
import {
  buildMilestoneActionPlan,
  buildMilestoneForecastQualityReport,
  type MilestoneActionPlan,
  type MilestoneForecastQualityReport,
} from '@/milestone/insights';

/**
 * Get all active milestone states for user's cards (current period only)
 * Joins with milestoneDefinitions to get full milestone data
 * @param userCardIds - Array of user card IDs
 * @returns Array of milestones with progress and definition data
 */
export async function getMilestonesForUserCards(
  userCardIds: number[]
): Promise<MilestoneWithProgress[]> {
  if (userCardIds.length === 0) {
    return [];
  }

  // Fetch milestone states with joined definitions
  const results = await db
    .select({
      // From milestoneState
      id: milestoneState.id,
      userCardId: milestoneState.userCardId,
      milestoneDefId: milestoneState.milestoneDefId,
      period: milestoneState.period,
      periodStart: milestoneState.periodStart,
      periodEnd: milestoneState.periodEnd,
      currentValue: milestoneState.currentValue,
      thresholdValue: milestoneState.thresholdValue,
      isAchieved: milestoneState.isAchieved,
      lastUpdated: milestoneState.lastUpdated,
      // From milestoneDefinitions
      type: milestoneDefinitions.type,
      threshold: milestoneDefinitions.threshold,
      bonusType: milestoneDefinitions.bonusType,
      bonusValue: milestoneDefinitions.bonusValue,
      periodType: milestoneDefinitions.period,
      description: milestoneDefinitions.description,
      cardId: milestoneDefinitions.cardId,
    })
    .from(milestoneState)
    .leftJoin(
      milestoneDefinitions,
      eq(milestoneState.milestoneDefId, milestoneDefinitions.id)
    )
    .where(inArray(milestoneState.userCardId, userCardIds));

  // Filter to current period only
  const now = new Date();
  const defined = results.filter((m) => m.periodType) as MilestoneWithProgress[];
  return selectLiveMilestones(defined, await getCardYearSettings(userCardIds), now);
}

export interface MilestoneForecastInsights {
  qualityReport: MilestoneForecastQualityReport;
  actionPlan: MilestoneActionPlan;
}

export async function getMilestoneForecastInsightsForUserCards(
  userCardIds: number[],
  options?: { now?: Date; actionLimit?: number }
): Promise<MilestoneForecastInsights> {
  const milestones = await getMilestonesForUserCards(userCardIds);
  const forecasts = buildMilestoneForecasts(milestones, options?.now);
  return {
    qualityReport: buildMilestoneForecastQualityReport(forecasts),
    actionPlan: buildMilestoneActionPlan(forecasts, {
      limit: options?.actionLimit ?? 5,
      now: options?.now,
    }),
  };
}

/**
 * Activate milestone tracking for a card (creates milestone state for current period)
 * @param userCardId - User card ID
 * @param milestoneDefId - Milestone definition ID
 * @returns Milestone state, existing if already tracked this period
 */
export async function activateMilestone(
  userCardId: number,
  milestoneDefId: number
): Promise<MilestoneState> {
  const state = db.transaction((tx) => {
    const [definition] = tx
      .select()
      .from(milestoneDefinitions)
      .where(and(eq(milestoneDefinitions.id, milestoneDefId), eq(milestoneDefinitions.retired, false)))
      .all();

    if (!definition) {
      throw new Error(`Milestone definition ${milestoneDefId} not found`);
    }

    const settings = readCardYearSettings(tx, [userCardId]);
    const periodType = definition.period as PeriodType;
    // Until the user gives the card's date, the calendar year only holds the place.
    const { period, periodStart, periodEnd } =
      getMilestonePeriod(periodType, definition.bonusType, settings.get(userCardId)) ?? getCurrentPeriod(periodType);

    const rows = tx
      .select({ state: milestoneState, definition: milestoneDefinitions })
      .from(milestoneState)
      .innerJoin(milestoneDefinitions, eq(milestoneState.milestoneDefId, milestoneDefinitions.id))
      .where(eq(milestoneState.userCardId, userCardId))
      .all()
      .map((row) => ({ ...row, ...row.state, periodType: row.definition.period, bonusType: row.definition.bonusType }));
    const tracked = selectLiveMilestones(rows, settings);

    const same = tracked.find((row) => row.definition.id === definition.id);
    if (same) return same.state;

    // Updated terms retire the old definition. Move its progress to the new terms, because tracking
    // both would count the same spend twice. With several live tiers the successor is ambiguous.
    const isSameKind = (other: MilestoneDefinition) =>
      other.cardId === definition.cardId && other.type === definition.type && other.period === definition.period;
    const retired = tracked.find((row) => row.definition.retired && isSameKind(row.definition));
    const liveTiers = tx
      .select()
      .from(milestoneDefinitions)
      .where(and(eq(milestoneDefinitions.cardId, definition.cardId), eq(milestoneDefinitions.retired, false)))
      .all()
      .filter(isSameKind);
    const successor = retired && liveTiers.length === 1;
    // A bonus already earned under the old terms stays in the history.
    if (successor && !retired.state.isAchieved) {
      const [moved] = tx
        .update(milestoneState)
        .set({
          milestoneDefId: definition.id,
          thresholdValue: definition.threshold,
          isAchieved: retired.state.currentValue >= definition.threshold,
          lastUpdated: new Date(),
        })
        .where(eq(milestoneState.id, retired.state.id))
        .returning()
        .all();
      return moved;
    }

    const carried = successor ? retired.state.currentValue : 0;
    const [created] = tx
      .insert(milestoneState)
      .values({
        userCardId,
        milestoneDefId,
        period,
        periodStart,
        periodEnd,
        currentValue: carried,
        thresholdValue: definition.threshold,
        isAchieved: carried >= definition.threshold,
      })
      .returning()
      .all();
    return created;
  }, { behavior: 'immediate' });

  const [card] = await db
    .select({ userId: userCards.userId })
    .from(userCards)
    .where(eq(userCards.id, userCardId))
    .limit(1);
  if (card) {
    queueSupabaseUserSync(card.userId);
  }

  return state;
}

/**
 * Update milestone progress and auto-achieve if threshold reached
 * @param milestoneStateId - Milestone state ID
 * @param newValue - New current value
 * @returns Updated milestone state
 */
export async function updateMilestoneProgress(
  milestoneStateId: number,
  newValue: number
): Promise<MilestoneState> {
  // Fetch current state to get threshold
  const [current] = await db
    .select()
    .from(milestoneState)
    .where(eq(milestoneState.id, milestoneStateId))
    .limit(1);

  if (!current) {
    throw new Error(`Milestone state ${milestoneStateId} not found`);
  }

  // Auto-achieve if threshold reached
  const isAchieved = newValue >= current.thresholdValue;

  const [updated] = await db
    .update(milestoneState)
    .set({
      currentValue: newValue,
      isAchieved,
      lastUpdated: new Date(),
    })
    .where(eq(milestoneState.id, milestoneStateId))
    .returning();

  const [card] = await db
    .select({ userId: userCards.userId })
    .from(userCards)
    .where(eq(userCards.id, current.userCardId))
    .limit(1);
  if (card) {
    queueSupabaseUserSync(card.userId);
  }

  return updated;
}

/**
 * Get milestone history for a card+definition (all past periods)
 * Used to preserve achievement data per locked decision
 * @param userCardId - User card ID
 * @param milestoneDefId - Milestone definition ID
 * @returns Array of past milestone states, sorted by period start descending
 */
export async function getMilestoneHistory(
  userCardId: number,
  milestoneDefId: number
): Promise<MilestoneState[]> {
  return await db
    .select()
    .from(milestoneState)
    .where(
      and(
        eq(milestoneState.userCardId, userCardId),
        eq(milestoneState.milestoneDefId, milestoneDefId)
      )
    )
    .orderBy(desc(milestoneState.periodStart));
}

/**
 * Deactivate milestone tracking (delete milestone state)
 * @param milestoneStateId - Milestone state ID
 * @returns Deleted milestone state
 */
export async function deactivateMilestone(
  milestoneStateId: number
): Promise<MilestoneState> {
  const [existing] = await db
    .select({ userCardId: milestoneState.userCardId })
    .from(milestoneState)
    .where(eq(milestoneState.id, milestoneStateId))
    .limit(1);

  const [deleted] = await db
    .delete(milestoneState)
    .where(eq(milestoneState.id, milestoneStateId))
    .returning();

  if (!deleted) {
    throw new Error(`Milestone state ${milestoneStateId} not found`);
  }

  if (existing) {
    const [card] = await db
      .select({ userId: userCards.userId })
      .from(userCards)
      .where(eq(userCards.id, existing.userCardId))
      .limit(1);
    if (card) {
      queueSupabaseUserSync(card.userId);
    }
  }

  return deleted;
}
