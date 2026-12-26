import { db } from '@/db/client';
import { milestoneDefinitions } from '@/db/schema';
import { and, eq, inArray } from 'drizzle-orm';
import type { MilestoneDefinition } from '@/db/schema';
import { buildMilestoneCoverageReport, type MilestoneCoverageReport } from '@/milestone/coverage';

/**
 * Get milestone definitions for multiple cards
 * @param cardDbIds - Array of card database IDs
 * @returns Array of milestone definitions for the given cards
 */
export async function getMilestoneDefinitionsForCards(
  cardDbIds: number[]
): Promise<MilestoneDefinition[]> {
  if (cardDbIds.length === 0) {
    return [];
  }

  return await db
    .select()
    .from(milestoneDefinitions)
    .where(and(inArray(milestoneDefinitions.cardId, cardDbIds), eq(milestoneDefinitions.retired, false)));
}

/**
 * Get milestone definitions for a single card
 * @param cardDbId - Card database ID
 * @returns Array of milestone definitions for the card
 */
export async function getMilestoneDefinitionsForCard(
  cardDbId: number
): Promise<MilestoneDefinition[]> {
  return await db
    .select()
    .from(milestoneDefinitions)
    .where(and(eq(milestoneDefinitions.cardId, cardDbId), eq(milestoneDefinitions.retired, false)));
}

export async function getMilestoneCoverageReportForCards(
  cardDbIds: number[]
): Promise<MilestoneCoverageReport> {
  const definitions = await getMilestoneDefinitionsForCards(cardDbIds);
  return buildMilestoneCoverageReport(definitions);
}
