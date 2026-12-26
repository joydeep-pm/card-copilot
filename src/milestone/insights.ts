import {
  buildMilestoneStrategies,
  type MilestoneForecast,
  type MilestoneRiskLevel,
} from '@/milestone/forecast';

export interface MilestoneForecastQualityReport {
  totalForecasts: number;
  countsByRisk: Record<MilestoneRiskLevel, number>;
  avgCompletionProbability: number;
  avgProjectedGapRatio: number;
  dueSoonCount: number;
  atRiskDueSoonCount: number;
  topRiskMilestoneIds: number[];
}

export interface MilestoneActionPlanItem {
  milestoneId: number;
  userCardId: number;
  description: string;
  riskLevel: MilestoneRiskLevel;
  urgencyScore: number;
  amountNeededThisWeek: number;
  amountNeededPerDay: number;
  suggestedCadence: 'daily' | 'alternate_days' | 'weekly';
  rationale: string;
}

export interface MilestoneActionPlan {
  generatedAt: string;
  totalCandidates: number;
  items: MilestoneActionPlanItem[];
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function riskWeight(risk: MilestoneRiskLevel): number {
  switch (risk) {
    case 'expired':
      return 4;
    case 'at_risk':
      return 3;
    case 'watch':
      return 2;
    default:
      return 1;
  }
}

function safeRatio(numerator: number, denominator: number): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return 0;
  return numerator / denominator;
}

export function buildMilestoneForecastQualityReport(
  forecasts: MilestoneForecast[],
  options?: { dueSoonDays?: number; topRiskLimit?: number }
): MilestoneForecastQualityReport {
  const dueSoonDays = Math.max(1, Math.min(options?.dueSoonDays ?? 7, 60));
  const topRiskLimit = Math.max(1, Math.min(options?.topRiskLimit ?? 5, 20));
  const countsByRisk: Record<MilestoneRiskLevel, number> = {
    on_track: 0,
    watch: 0,
    at_risk: 0,
    expired: 0,
  };

  let probabilityTotal = 0;
  let projectedGapRatioTotal = 0;
  let dueSoonCount = 0;
  let atRiskDueSoonCount = 0;

  forecasts.forEach((forecast) => {
    countsByRisk[forecast.riskLevel] += 1;
    probabilityTotal += forecast.completionProbability;
    projectedGapRatioTotal += safeRatio(forecast.projectedGap, forecast.thresholdValue);
    const dueSoon = forecast.daysRemaining >= 0 && forecast.daysRemaining <= dueSoonDays;
    if (dueSoon) {
      dueSoonCount += 1;
      if (forecast.riskLevel === 'at_risk' || forecast.riskLevel === 'watch') {
        atRiskDueSoonCount += 1;
      }
    }
  });

  const topRiskMilestoneIds = [...forecasts]
    .sort(
      (a, b) =>
        riskWeight(b.riskLevel) - riskWeight(a.riskLevel) ||
        b.projectedGap - a.projectedGap ||
        a.daysRemaining - b.daysRemaining
    )
    .slice(0, topRiskLimit)
    .map((item) => item.milestoneId);

  const total = forecasts.length || 1;
  return {
    totalForecasts: forecasts.length,
    countsByRisk,
    avgCompletionProbability: round2(probabilityTotal / total),
    avgProjectedGapRatio: round2(projectedGapRatioTotal / total),
    dueSoonCount,
    atRiskDueSoonCount,
    topRiskMilestoneIds,
  };
}

function inferCadence(item: { riskLevel: MilestoneRiskLevel; amountNeededPerDay: number }): MilestoneActionPlanItem['suggestedCadence'] {
  if (item.riskLevel === 'at_risk') return 'daily';
  if (item.amountNeededPerDay >= 1000) return 'alternate_days';
  return 'weekly';
}

function buildRationale(forecast: MilestoneForecast, amountNeededThisWeek: number): string {
  if (forecast.riskLevel === 'expired') return 'Window ended; review for next cycle and avoid duplicate nudges.';
  if (forecast.riskLevel === 'at_risk') {
    return `Projected shortfall ₹${Math.round(forecast.projectedGap)}; target ~₹${amountNeededThisWeek} this week to recover pace.`;
  }
  if (forecast.riskLevel === 'watch') {
    return `Pace is borderline; maintain ~₹${amountNeededThisWeek} this week to stay on track.`;
  }
  return 'Healthy progress; light monitoring is sufficient.';
}

export function buildMilestoneActionPlan(
  forecasts: MilestoneForecast[],
  options?: { limit?: number; now?: Date }
): MilestoneActionPlan {
  const limit = Math.max(1, Math.min(options?.limit ?? 5, 20));
  const strategies = buildMilestoneStrategies(forecasts, { limit: Math.max(limit, 3) });
  const byMilestoneId = new Map(strategies.map((item) => [item.milestoneId, item]));

  const items = forecasts
    .filter((forecast) => forecast.riskLevel === 'at_risk' || forecast.riskLevel === 'watch')
    .map<MilestoneActionPlanItem>((forecast) => {
      const strategy = byMilestoneId.get(forecast.milestoneId);
      const amountNeededThisWeek = strategy?.amountNeededThisWeek ?? Math.round(forecast.remainingValue);
      const amountNeededPerDay = strategy?.amountNeededPerDay ?? Math.round(forecast.paceRequiredPerDay);
      const urgencyScore = round2(
        riskWeight(forecast.riskLevel) +
          Math.min(forecast.projectedGap / 25000, 2) +
          (forecast.daysRemaining <= 7 ? 1 : forecast.daysRemaining <= 14 ? 0.5 : 0)
      );

      return {
        milestoneId: forecast.milestoneId,
        userCardId: forecast.userCardId,
        description: forecast.description,
        riskLevel: forecast.riskLevel,
        urgencyScore,
        amountNeededThisWeek,
        amountNeededPerDay,
        suggestedCadence: inferCadence({ riskLevel: forecast.riskLevel, amountNeededPerDay }),
        rationale: buildRationale(forecast, amountNeededThisWeek),
      };
    })
    .sort(
      (a, b) =>
        b.urgencyScore - a.urgencyScore ||
        b.amountNeededThisWeek - a.amountNeededThisWeek ||
        a.description.localeCompare(b.description)
    )
    .slice(0, limit);

  return {
    generatedAt: (options?.now ?? new Date()).toISOString(),
    totalCandidates: items.length,
    items,
  };
}

