import { normalizeMerchantKey } from './merchantKey';
import type { TransactionLog } from '@/db/operations/transactions';

export interface CapPeriodUsage {
  monthly: number;
  quarterly: number;
  annual: number;
}

/** Card-wide spend per period, plus the same split for caps that cover one category or merchant. */
export interface CardCapUsageSnapshot extends CapPeriodUsage {
  byCategory?: Record<string, CapPeriodUsage>;
  byMerchant?: Record<string, CapPeriodUsage>;
}

const emptyUsage = (): CapPeriodUsage => ({ monthly: 0, quarterly: 0, annual: 0 });

/** Entries logged before the card used was recorded only know the recommended card. */
export function usedCardId(tx: TransactionLog): number | null {
  return tx.usedUserCardId === undefined ? tx.recommendedUserCardId : tx.usedUserCardId;
}

function quarterStartOf(date: Date): Date {
  const month = date.getMonth();
  const quarterStartMonth = Math.floor(month / 3) * 3;
  return new Date(date.getFullYear(), quarterStartMonth, 1, 0, 0, 0, 0);
}

export function buildCapUsageByUserCardId(
  transactions: TransactionLog[],
  now: Date = new Date()
): Record<number, CardCapUsageSnapshot> {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).getTime();
  const quarterStart = quarterStartOf(now).getTime();
  const yearStart = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0).getTime();

  const usageByCard: Record<number, Required<CardCapUsageSnapshot>> = {};

  for (const tx of transactions) {
    const cardId = usedCardId(tx);
    if (!cardId) continue;
    if (!Number.isFinite(tx.amount) || tx.amount <= 0) continue;

    const card = (usageByCard[cardId] ??= { ...emptyUsage(), byCategory: {}, byMerchant: {} });
    const category = (card.byCategory[tx.merchantCategory] ??= emptyUsage());
    const merchant = (card.byMerchant[normalizeMerchantKey(tx.merchantName)] ??= emptyUsage());

    for (const usage of [card, category, merchant]) {
      if (tx.loggedAt >= yearStart) usage.annual += tx.amount;
      if (tx.loggedAt >= quarterStart) usage.quarterly += tx.amount;
      if (tx.loggedAt >= monthStart) usage.monthly += tx.amount;
    }
  }

  return usageByCard;
}
