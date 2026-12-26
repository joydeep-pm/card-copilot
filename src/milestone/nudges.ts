import { buildMilestoneForecasts, type MilestoneForecast, type MilestoneRiskLevel } from './forecast';
import type { MilestoneWithProgress } from './types';

export type MilestoneNudgeReason = 'deadline' | 'pace' | 'expired';

export interface MilestoneNudge {
  milestoneId: number;
  userCardId: number;
  cardName: string;
  description: string;
  daysRemaining: number;
  progressPct: number;
  riskLevel: MilestoneRiskLevel;
  projectedGap: number;
  reason: MilestoneNudgeReason;
}

export type MilestoneNudgeOrderVariant = 'urgency_then_card' | 'urgency_then_merchant';

export interface BuildMilestoneNudgesConfig {
  windowDays?: number;
  limit?: number;
  includeWatch?: boolean;
  dedupeByCard?: boolean;
  cardNameByUserCardId?: Record<number, string>;
  orderVariant?: MilestoneNudgeOrderVariant;
  merchantNameByMilestoneId?: Record<number, string>;
}

const DEFAULT_WINDOW_DAYS = 7;
const DEFAULT_LIMIT = 2;

function riskPriority(riskLevel: MilestoneRiskLevel): number {
  if (riskLevel === 'expired') return 4;
  if (riskLevel === 'at_risk') return 3;
  if (riskLevel === 'watch') return 2;
  return 1;
}

function resolveReason(forecast: MilestoneForecast, windowDays: number): MilestoneNudgeReason {
  if (forecast.riskLevel === 'expired' || forecast.daysRemaining < 0) return 'expired';
  if (forecast.daysRemaining <= windowDays) return 'deadline';
  return 'pace';
}

function shouldInclude(forecast: MilestoneForecast, config: Required<Pick<BuildMilestoneNudgesConfig, 'windowDays' | 'includeWatch'>>) {
  if (forecast.riskLevel === 'expired' || forecast.riskLevel === 'at_risk') {
    return true;
  }
  if (!config.includeWatch) return false;
  return forecast.riskLevel === 'watch' && forecast.daysRemaining <= config.windowDays;
}

export function buildMilestoneNudges(
  milestones: MilestoneWithProgress[],
  config: BuildMilestoneNudgesConfig = {},
  now: Date = new Date()
): MilestoneNudge[] {
  const windowDays = Math.max(1, Math.min(config.windowDays ?? DEFAULT_WINDOW_DAYS, 30));
  const limit = Math.max(1, Math.min(config.limit ?? DEFAULT_LIMIT, 6));
  const includeWatch = config.includeWatch ?? true;
  const dedupeByCard = config.dedupeByCard ?? true;
  const cardNameByUserCardId = config.cardNameByUserCardId ?? {};
  const orderVariant = config.orderVariant ?? 'urgency_then_card';
  const merchantNameByMilestoneId = config.merchantNameByMilestoneId ?? {};

  const nudges = buildMilestoneForecasts(milestones, now)
    .filter((forecast) => shouldInclude(forecast, { windowDays, includeWatch }))
    .map((forecast) => {
      const progressPct = Math.max(
        0,
        Math.min(100, Math.round((forecast.currentValue / Math.max(forecast.thresholdValue, 1)) * 100))
      );

      return {
        milestoneId: forecast.milestoneId,
        userCardId: forecast.userCardId,
        cardName: cardNameByUserCardId[forecast.userCardId] ?? 'Card',
        description: forecast.description,
        daysRemaining: forecast.daysRemaining,
        progressPct,
        riskLevel: forecast.riskLevel,
        projectedGap: Math.max(0, Math.round(forecast.projectedGap)),
        reason: resolveReason(forecast, windowDays),
      };
    })
    .sort((a, b) => {
      const byPriority = riskPriority(b.riskLevel) - riskPriority(a.riskLevel);
      if (byPriority !== 0) return byPriority;
      const byDays = a.daysRemaining - b.daysRemaining;
      if (byDays !== 0) return byDays;
      const byGap = b.projectedGap - a.projectedGap;
      if (byGap !== 0) return byGap;
      if (orderVariant === 'urgency_then_merchant') {
        const aMerchant = merchantNameByMilestoneId[a.milestoneId] ?? '';
        const bMerchant = merchantNameByMilestoneId[b.milestoneId] ?? '';
        const byMerchant = aMerchant.localeCompare(bMerchant);
        if (byMerchant !== 0) return byMerchant;
      }
      return a.cardName.localeCompare(b.cardName);
    });

  if (!dedupeByCard) {
    return nudges.slice(0, limit);
  }

  const seenCards = new Set<number>();
  const deduped: MilestoneNudge[] = [];
  for (const nudge of nudges) {
    if (seenCards.has(nudge.userCardId)) continue;
    deduped.push(nudge);
    seenCards.add(nudge.userCardId);
    if (deduped.length >= limit) break;
  }

  return deduped;
}
