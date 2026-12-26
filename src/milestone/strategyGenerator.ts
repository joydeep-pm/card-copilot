import type { Merchant } from '@/db/schema';
import { buildMilestoneStrategies, type MilestoneForecast, type MilestoneRiskLevel } from './forecast';

export type StrategyChannel = 'online' | 'pos' | 'upi' | 'app' | 'offline';

export interface MilestoneStrategyAction {
  milestoneId: number;
  userCardId: number;
  cardName: string;
  description: string;
  riskLevel: MilestoneRiskLevel;
  amountNeededThisWeek: number;
  amountNeededPerDay: number;
  merchantId: number | null;
  merchantName: string;
  merchantCategory: string;
  channel: StrategyChannel;
  rationale: string;
  searchQuery: string;
}

export interface BuildMilestoneStrategyActionsInput {
  forecasts: MilestoneForecast[];
  recents?: Merchant[];
  cardNameByUserCardId?: Record<number, string>;
  limit?: number;
}

const CATEGORY_KEYWORDS: { category: string; keywords: string[] }[] = [
  { category: 'dining', keywords: ['dining', 'food', 'restaurant', 'swiggy', 'zomato'] },
  { category: 'groceries', keywords: ['grocery', 'groc', 'instamart', 'fresh', 'mart'] },
  { category: 'travel', keywords: ['travel', 'flight', 'hotel', 'trip', 'mmt', 'makemytrip'] },
  { category: 'fuel', keywords: ['fuel', 'petrol', 'diesel', 'iocl', 'hpcl', 'bpcl'] },
  { category: 'shopping', keywords: ['shopping', 'amazon', 'flipkart', 'myntra', 'nykaa'] },
  { category: 'utility', keywords: ['utility', 'bill', 'electricity', 'broadband', 'recharge'] },
];

const CATEGORY_FALLBACK_MERCHANTS: Record<string, string> = {
  dining: 'Swiggy',
  groceries: 'Instamart',
  travel: 'MakeMyTrip',
  fuel: 'IndianOil',
  shopping: 'Amazon',
  utility: 'Airtel',
  general: 'Amazon',
};

function inferCategory(description: string): string {
  const normalized = description.toLowerCase();
  const match = CATEGORY_KEYWORDS.find((entry) =>
    entry.keywords.some((keyword) => normalized.includes(keyword))
  );
  return match?.category ?? 'general';
}

function normalizeChannel(input: string | null | undefined): StrategyChannel {
  if (!input) return 'online';
  const lowered = input.toLowerCase();
  if (lowered === 'pos') return 'pos';
  if (lowered === 'upi') return 'upi';
  if (lowered === 'app') return 'app';
  if (lowered === 'offline') return 'offline';
  return 'online';
}

function formatChannel(channel: StrategyChannel) {
  if (channel === 'pos') return 'POS';
  if (channel === 'upi') return 'UPI';
  return channel.charAt(0).toUpperCase() + channel.slice(1);
}

function roundAmountForQuery(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 500;
  return Math.max(100, Math.round(value / 100) * 100);
}

function resolveMerchantForCategory(category: string, recents: Merchant[]): Merchant | null {
  if (recents.length === 0) return null;
  const exact = recents.find((item) => item.primaryCategory?.toLowerCase() === category);
  if (exact) return exact;
  return recents[0] ?? null;
}

function buildRationale(riskLevel: MilestoneRiskLevel, category: string): string {
  const urgency = riskLevel === 'at_risk' || riskLevel === 'expired' ? 'High urgency' : 'Stay on pace';
  if (category === 'general') {
    return `${urgency}: prioritize this spend target this week.`;
  }
  return `${urgency}: route ${category} spend to keep this milestone healthy.`;
}

function riskWeight(riskLevel: MilestoneRiskLevel): number {
  if (riskLevel === 'expired') return 4;
  if (riskLevel === 'at_risk') return 3;
  if (riskLevel === 'watch') return 2;
  return 1;
}

export function buildMilestoneStrategyActions({
  forecasts,
  recents = [],
  cardNameByUserCardId = {},
  limit = 3,
}: BuildMilestoneStrategyActionsInput): MilestoneStrategyAction[] {
  const safeLimit = Math.max(1, Math.min(limit, 6));
  const baseStrategies = buildMilestoneStrategies(forecasts, { limit: safeLimit * 2 });
  const dedupe = new Set<string>();
  const actions: MilestoneStrategyAction[] = [];

  for (const strategy of baseStrategies) {
    const category = inferCategory(strategy.description);
    const merchant = resolveMerchantForCategory(category, recents);
    const merchantName = merchant?.name ?? CATEGORY_FALLBACK_MERCHANTS[category] ?? CATEGORY_FALLBACK_MERCHANTS.general;
    const channel = normalizeChannel(merchant?.defaultChannel);
    const roundedAmount = roundAmountForQuery(strategy.amountNeededThisWeek);
    const dedupeKey = `${strategy.userCardId}:${merchantName.toLowerCase()}:${roundedAmount}:${channel}`;

    if (dedupe.has(dedupeKey)) continue;
    dedupe.add(dedupeKey);

    actions.push({
      milestoneId: strategy.milestoneId,
      userCardId: strategy.userCardId,
      cardName: cardNameByUserCardId[strategy.userCardId] ?? 'Card',
      description: strategy.description,
      riskLevel: strategy.riskLevel,
      amountNeededThisWeek: roundedAmount,
      amountNeededPerDay: roundAmountForQuery(strategy.amountNeededPerDay),
      merchantId: merchant?.id ?? null,
      merchantName,
      merchantCategory: merchant?.primaryCategory ?? category,
      channel,
      rationale: buildRationale(strategy.riskLevel, category),
      searchQuery: `${merchantName} ₹${roundedAmount.toLocaleString('en-IN')} ${formatChannel(channel)}`,
    });

    if (actions.length >= safeLimit) break;
  }

  return actions.sort((a, b) => {
    const byRisk = riskWeight(b.riskLevel) - riskWeight(a.riskLevel);
    if (byRisk !== 0) return byRisk;
    return b.amountNeededThisWeek - a.amountNeededThisWeek;
  });
}

export function buildStrategyMerchantSearchRoute(strategy: MilestoneStrategyAction): string {
  const query = encodeURIComponent(strategy.searchQuery);
  const merchantParam = strategy.merchantId ? `&merchantId=${strategy.merchantId}` : '';
  return `/(tabs)/merchant-search?q=${query}${merchantParam}&source=strategy`;
}
