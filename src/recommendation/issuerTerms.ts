import { resolveMerchantSpend } from '@/catalogue/merchantSpend';
import { estimatePilotReward, findPilotTerms, type PilotTerms, type SpendGroup } from '@/catalogue/pilotTerms';
import type { TransactionLog } from '@/db/operations/transactions';
import { canonicalChannel } from './channels';

/** Used only where the issuer publishes no rupee value, and always disclosed. */
export const ASSUMED_POINT_VALUE_INR = 1;

export interface IssuerReward {
  terms: PilotTerms;
  group: SpendGroup;
  accelerated: boolean;
  excluded: boolean;
  points: number;
  valueInr: number;
  pointValueInr: number;
  assumptions: string[];
}

interface CapUsage {
  accelerated: number;
  byGroup: Partial<Record<SpendGroup, number>>;
  /** Some logged spend could not be typed, so it may have used a cap. */
  incomplete: boolean;
}

interface Spend {
  merchantName: string;
  channel: string;
  amount: number;
}

function estimate(terms: PilotTerms, spend: Spend, usage: CapUsage) {
  // These terms describe card payments. UPI is not covered by them.
  if (canonicalChannel(spend.channel) === 'upi') return null;
  const kind = resolveMerchantSpend(spend.merchantName);
  if (!kind) return null;
  const group = terms.sameAs[kind.group] ?? kind.group;
  const capGroups = terms.groupCaps.find((entry) => entry.shared && entry.groups.includes(group))?.groups ?? [group];
  const result = estimatePilotReward(terms, {
    amount: spend.amount,
    group,
    route: kind.route,
    acceleratedUsed: usage.accelerated,
    groupUsed: capGroups.reduce((sum, item) => sum + (usage.byGroup[item] ?? 0), 0),
  });
  return result.status === 'unknown' ? null : { group, result };
}

/** Replays this calendar month's logged spend on the card to find how much of each cap is used. */
function monthToDateUsage(terms: PilotTerms, history: TransactionLog[], now: Date): CapUsage {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const usage: CapUsage = { accelerated: 0, byGroup: {}, incomplete: false };
  const thisMonth = history
    .filter((tx) => tx.loggedAt >= monthStart && Number.isFinite(tx.amount) && tx.amount > 0)
    .sort((a, b) => a.loggedAt - b.loggedAt);

  for (const tx of thisMonth) {
    const past = estimate(terms, tx, usage);
    if (!past) usage.incomplete = true;
    if (past?.result.status !== 'earned' || !past.result.cap) continue;
    const used = past.result.cap.unit === 'spend' ? tx.amount : past.result.cappedPoints;
    if (past.result.accelerated) usage.accelerated += used;
    else usage.byGroup[past.group] = (usage.byGroup[past.group] ?? 0) + used;
  }
  return usage;
}

export function hasIssuerTerms(issuer: string | null, cardName: string | null): boolean {
  return Boolean(findPilotTerms(issuer, cardName));
}

/** Reward under the issuer's published terms, or null when they cannot be applied to this spend. */
export function getIssuerReward(input: {
  issuer: string | null;
  cardName: string | null;
  spend: Spend;
  /** Logged transactions paid with this card. */
  cardHistory: TransactionLog[];
  now?: Date;
}): IssuerReward | null {
  const terms = findPilotTerms(input.issuer, input.cardName);
  if (!terms) return null;

  const usage = monthToDateUsage(terms, input.cardHistory, input.now ?? new Date());
  const current = estimate(terms, input.spend, usage);
  if (!current) return null;
  const { group, result } = current;

  // The bank adds a leftover part-block to the next purchase, so it still has value.
  const leftover = result.status === 'earned' ? (result.carriedOut / terms.base.per) * terms.base.points : 0;
  const points = result.points + leftover;
  const pointValueInr = terms.statedPointValueInr?.value ?? ASSUMED_POINT_VALUE_INR;
  const assumptions = ['issuer_terms_match', 'merchant_type_inferred'];
  if (result.status === 'excluded') assumptions.push('issuer_excludes_spend');
  if (leftover > 0) assumptions.push('remainder_carries_forward');
  if (points > 0 && !terms.statedPointValueInr) assumptions.push('point_value_assumed');
  if (result.status === 'earned' && result.cap) {
    if (input.cardHistory.length === 0 || usage.incomplete) assumptions.push('cap_usage_unknown');
    else if (result.cap.period !== 'calendar_month') assumptions.push('calendar_period_assumed');
    if (result.limited) assumptions.push('issuer_cap_reached');
  }

  return {
    terms,
    group,
    accelerated: result.status === 'earned' && result.accelerated,
    excluded: result.status === 'excluded',
    points,
    valueInr: points * pointValueInr,
    pointValueInr,
    assumptions,
  };
}
