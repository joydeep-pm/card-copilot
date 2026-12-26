import type { MilestoneDefinition } from '@/db/schema';

export type MilestoneBenefitBucket =
  | 'fee_waiver'
  | 'welcome_bonus'
  | 'cashback_bonus'
  | 'points_bonus'
  | 'voucher'
  | 'lounge'
  | 'movie'
  | 'golf'
  | 'transaction_count'
  | 'category_spend'
  | 'other';

export interface MilestoneCoverageItem {
  milestoneId: number;
  cardId: number;
  bucket: MilestoneBenefitBucket;
  period: string;
  type: string;
  bonusType: string;
  description: string;
}

export interface MilestoneCoverageReport {
  total: number;
  byBucket: Record<MilestoneBenefitBucket, number>;
  byPeriod: Record<string, number>;
  byType: Record<string, number>;
  unknownLikeCount: number;
  unknownLikeMilestoneIds: number[];
}

function normalizedText(...parts: (string | null | undefined)[]) {
  return parts.filter(Boolean).join(' ').trim().toLowerCase();
}

function includesAny(text: string, terms: string[]) {
  return terms.some((term) => text.includes(term));
}

export function classifyMilestoneBenefit(definition: MilestoneDefinition): MilestoneBenefitBucket {
  const type = (definition.type ?? '').toLowerCase();
  const bonusType = (definition.bonusType ?? '').toLowerCase();
  const desc = normalizedText(definition.description);
  const all = normalizedText(type, bonusType, desc);

  if (includesAny(all, ['lounge', 'airport lounge'])) return 'lounge';
  if (includesAny(all, ['movie', 'inox', 'pvr', 'bogo'])) return 'movie';
  if (includesAny(all, ['golf'])) return 'golf';
  if (includesAny(all, ['fee waiver', 'annual fee', 'waiver'])) return 'fee_waiver';
  if (includesAny(all, ['welcome bonus', 'welcome'])) return 'welcome_bonus';
  if (type.includes('transaction_count') || includesAny(all, ['transaction count', 'txns'])) {
    return 'transaction_count';
  }
  if (type.includes('category_spend')) return 'category_spend';
  if (bonusType.includes('voucher') || includesAny(all, ['voucher', 'coupon'])) return 'voucher';
  if (bonusType.includes('cashback') || includesAny(all, ['cashback'])) return 'cashback_bonus';
  if (bonusType.includes('point') || includesAny(all, ['points', 'miles'])) return 'points_bonus';
  return 'other';
}

export function buildMilestoneCoverageItems(definitions: MilestoneDefinition[]): MilestoneCoverageItem[] {
  return definitions.map((definition) => ({
    milestoneId: definition.id,
    cardId: definition.cardId,
    bucket: classifyMilestoneBenefit(definition),
    period: String(definition.period ?? 'unknown').toLowerCase() || 'unknown',
    type: String(definition.type ?? 'unknown').toLowerCase() || 'unknown',
    bonusType: String(definition.bonusType ?? 'unknown').toLowerCase() || 'unknown',
    description: definition.description ?? '',
  }));
}

export function buildMilestoneCoverageReport(definitions: MilestoneDefinition[]): MilestoneCoverageReport {
  const items = buildMilestoneCoverageItems(definitions);
  const byBucket: MilestoneCoverageReport['byBucket'] = {
    fee_waiver: 0,
    welcome_bonus: 0,
    cashback_bonus: 0,
    points_bonus: 0,
    voucher: 0,
    lounge: 0,
    movie: 0,
    golf: 0,
    transaction_count: 0,
    category_spend: 0,
    other: 0,
  };
  const byPeriod: Record<string, number> = {};
  const byType: Record<string, number> = {};
  const unknownLikeMilestoneIds: number[] = [];

  for (const item of items) {
    byBucket[item.bucket] += 1;
    byPeriod[item.period] = (byPeriod[item.period] ?? 0) + 1;
    byType[item.type] = (byType[item.type] ?? 0) + 1;
    if (item.bucket === 'other') {
      unknownLikeMilestoneIds.push(item.milestoneId);
    }
  }

  return {
    total: items.length,
    byBucket,
    byPeriod,
    byType,
    unknownLikeCount: unknownLikeMilestoneIds.length,
    unknownLikeMilestoneIds: unknownLikeMilestoneIds.slice(0, 50),
  };
}
