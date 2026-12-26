import { and, eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { getMilestoneSpendStatus, PERSONAL_GOAL, type MilestoneSpendStatus } from '@/catalogue/milestoneSpend';
import { cardDatabase, milestoneDefinitions, milestoneState, userCards, userPreferences } from '@/db/schema';
import { readCardYearSettings } from '@/db/operations/cardAnniversary';
import { selectLiveMilestones } from '@/milestone/cardYear';
import { queueSupabaseUserSync } from '@/remote/sync';

const TRANSACTION_HISTORY_KEY = 'transaction_history_v1';
const MIN_HISTORY_ITEMS = 200;
const HISTORY_WINDOW_MS = 400 * 24 * 60 * 60 * 1000;

export interface TransactionLog {
  id: string;
  userId: number;
  merchantId: number | null;
  merchantName: string;
  merchantCategory: string;
  channel: string;
  amount: number;
  recommendedUserCardId: number | null;
  recommendedCardName: string;
  /** null: paid with a card outside the wallet. Absent on entries logged before this was asked. */
  usedUserCardId?: number | null;
  usedCardName?: string | null;
  /** Estimate for the card used; 0 when no estimate exists for it. */
  expectedRewardValue: number;
  expectedRewardRate: number;
  /** A tracked bank milestone was not credited: the bank excludes this spend, or its treatment is unclear. */
  milestoneSkipped?: 'excluded' | 'unclear';
  loggedAt: number;
}

export interface LogTransactionInput {
  /** Idempotency key: logging the same event again returns the first entry. */
  eventId?: string;
  userId: number;
  merchantId?: number | null;
  merchantName: string;
  merchantCategory: string;
  channel: string;
  amount: number;
  recommendedUserCardId?: number | null;
  recommendedCardName: string;
  usedUserCardId: number | null;
  usedCardName: string | null;
  expectedRewardValue: number;
  expectedRewardRate: number;
}

export interface TransactionSummary {
  totalTransactions: number;
  thisMonthTransactions: number;
  totalAmount: number;
  thisMonthAmount: number;
  totalExpectedRewards: number;
  thisMonthExpectedRewards: number;
}

function parseHistory(value: string): TransactionLog[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is TransactionLog => (
      !!entry &&
      typeof entry === 'object' &&
      typeof (entry as TransactionLog).id === 'string' &&
      typeof (entry as TransactionLog).userId === 'number' &&
      typeof (entry as TransactionLog).merchantName === 'string' &&
      typeof (entry as TransactionLog).merchantCategory === 'string' &&
      typeof (entry as TransactionLog).channel === 'string' &&
      typeof (entry as TransactionLog).amount === 'number' &&
      typeof (entry as TransactionLog).recommendedCardName === 'string' &&
      typeof (entry as TransactionLog).expectedRewardValue === 'number' &&
      typeof (entry as TransactionLog).expectedRewardRate === 'number' &&
      typeof (entry as TransactionLog).loggedAt === 'number'
    ));
  } catch {
    return [];
  }
}

function historyFilter(userId: number) {
  return and(eq(userPreferences.userId, userId), eq(userPreferences.key, TRANSACTION_HISTORY_KEY));
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Credits milestones on the card. Returns why a bank milestone was left alone, if one was. */
function creditMilestones(
  tx: Transaction,
  userCardId: number,
  amount: number,
  spend: MilestoneSpendStatus,
  now: Date
): TransactionLog['milestoneSkipped'] {
  const rows = tx
    .select({
      state: milestoneState,
      bonusType: milestoneDefinitions.bonusType,
      periodType: milestoneDefinitions.period,
    })
    .from(milestoneState)
    .innerJoin(milestoneDefinitions, eq(milestoneState.milestoneDefId, milestoneDefinitions.id))
    .where(eq(milestoneState.userCardId, userCardId))
    .all()
    .map((row) => ({ ...row, ...row.state }));
  const active = selectLiveMilestones(rows, readCardYearSettings(tx, [userCardId]), now);

  let skipped: TransactionLog['milestoneSkipped'];
  for (const { state, bonusType } of active) {
    if (spend !== 'counts' && bonusType !== PERSONAL_GOAL) {
      skipped = spend;
      continue;
    }
    const nextValue = state.currentValue + amount;
    tx.update(milestoneState)
      .set({
        currentValue: nextValue,
        isAchieved: nextValue >= state.thresholdValue,
        lastUpdated: now,
      })
      .where(eq(milestoneState.id, state.id))
      .run();
  }
  return skipped;
}

/** Keep everything inside the annual window; beyond it keep only the most recent entries. */
function retainHistory(entries: TransactionLog[], now: number): TransactionLog[] {
  return entries.filter((entry, index) => index < MIN_HISTORY_ITEMS || entry.loggedAt >= now - HISTORY_WINDOW_MS);
}

/**
 * Log a transaction and credit milestones on the card that was used.
 * One synchronous transaction, so concurrent calls serialize and a failure leaves no partial write.
 */
export async function logTransaction(input: LogTransactionInput): Promise<TransactionLog> {
  const now = new Date();
  const usedUserCardId = input.usedUserCardId;

  const { entry, created } = db.transaction((tx) => {
    const [historyPref] = tx.select().from(userPreferences).where(historyFilter(input.userId)).limit(1).all();
    const existing = historyPref ? parseHistory(historyPref.value) : [];

    const duplicate = input.eventId ? existing.find((item) => item.id === input.eventId) : undefined;
    if (duplicate) return { entry: duplicate, created: false };

    let milestoneSkipped: TransactionLog['milestoneSkipped'];
    if (usedUserCardId !== null) {
      const [owned] = tx
        .select({ issuer: cardDatabase.issuer, cardName: cardDatabase.cardName })
        .from(userCards)
        .leftJoin(cardDatabase, eq(userCards.cardDbId, cardDatabase.id))
        .where(and(eq(userCards.id, usedUserCardId), eq(userCards.userId, input.userId)))
        .all();
      if (!owned) throw new Error('Card used is not in this wallet');
      const spend = getMilestoneSpendStatus(owned.issuer, owned.cardName, input.merchantName);
      milestoneSkipped = creditMilestones(tx, usedUserCardId, input.amount, spend, now);
    }

    const next: TransactionLog = {
      id: input.eventId ?? `${now.getTime()}-${Math.round(Math.random() * 1_000_000)}`,
      userId: input.userId,
      merchantId: input.merchantId ?? null,
      merchantName: input.merchantName,
      merchantCategory: input.merchantCategory,
      channel: input.channel,
      amount: input.amount,
      recommendedUserCardId: input.recommendedUserCardId ?? null,
      recommendedCardName: input.recommendedCardName,
      usedUserCardId,
      usedCardName: input.usedCardName,
      expectedRewardValue: input.expectedRewardValue,
      expectedRewardRate: input.expectedRewardRate,
      ...(milestoneSkipped ? { milestoneSkipped } : {}),
      loggedAt: now.getTime(),
    };
    const value = JSON.stringify(retainHistory([next, ...existing], now.getTime()));

    if (historyPref) {
      tx.update(userPreferences).set({ value }).where(eq(userPreferences.id, historyPref.id)).run();
    } else {
      tx.insert(userPreferences).values({ userId: input.userId, key: TRANSACTION_HISTORY_KEY, value }).run();
    }

    return { entry: next, created: true };
  }, { behavior: 'immediate' });

  if (created) queueSupabaseUserSync(input.userId);
  return entry;
}

export async function getTransactionHistory(userId: number, limit: number = 50): Promise<TransactionLog[]> {
  const [historyPref] = await db.select().from(userPreferences).where(historyFilter(userId)).limit(1);
  return historyPref ? parseHistory(historyPref.value).slice(0, limit) : [];
}

export async function clearTransactionHistory(userId: number): Promise<void> {
  await db
    .delete(userPreferences)
    .where(
      and(
        eq(userPreferences.userId, userId),
        eq(userPreferences.key, TRANSACTION_HISTORY_KEY)
      )
    );
  queueSupabaseUserSync(userId);
}

export async function getTransactionSummary(userId: number): Promise<TransactionSummary> {
  const all = await getTransactionHistory(userId, Infinity);
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const thisMonth = all.filter((item) => item.loggedAt >= monthStart);

  const sum = (arr: TransactionLog[], pick: (item: TransactionLog) => number) =>
    arr.reduce((acc, item) => acc + pick(item), 0);

  return {
    totalTransactions: all.length,
    thisMonthTransactions: thisMonth.length,
    totalAmount: sum(all, (item) => item.amount),
    thisMonthAmount: sum(thisMonth, (item) => item.amount),
    totalExpectedRewards: sum(all, (item) => item.expectedRewardValue),
    thisMonthExpectedRewards: sum(thisMonth, (item) => item.expectedRewardValue),
  };
}
