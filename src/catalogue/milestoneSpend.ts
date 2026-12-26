import { resolveMerchantSpend } from './merchantSpend';
import { findPilotTerms } from './pilotTerms';

/** Personal goals the user tracks for themselves. The bank's rules do not apply to them. */
export const PERSONAL_GOAL = 'tracking_goal';

export type MilestoneSpendStatus = 'counts' | 'excluded' | 'unclear';

/**
 * Whether spend at a merchant counts towards the bank's own milestones on a card.
 * Cards whose milestone terms are not in hand count all spend, as before.
 */
export function getMilestoneSpendStatus(
  issuer: string | null,
  cardName: string | null,
  merchantName: string
): MilestoneSpendStatus {
  const terms = findPilotTerms(issuer, cardName);
  if (!terms?.milestoneExcluded) return 'counts';
  const spend = resolveMerchantSpend(merchantName);
  if (!spend) return 'unclear';
  const group = terms.sameAs[spend.group] ?? spend.group;
  if (terms.milestoneExcluded.includes(group)) return 'excluded';
  return terms.unsettled.includes(group) ? 'unclear' : 'counts';
}
