import { differenceInCalendarDays } from 'date-fns';
import type { MilestoneWithProgress } from './types';

export type MilestoneRiskLevel = 'on_track' | 'watch' | 'at_risk' | 'expired';

export interface MilestoneForecast {
  milestoneId: number;
  userCardId: number;
  description: string;
  currentValue: number;
  thresholdValue: number;
  remainingValue: number;
  daysRemaining: number;
  elapsedDays: number;
  totalDays: number;
  paceRequiredPerDay: number;
  paceCurrentPerDay: number;
  projectedFinalValue: number;
  projectedGap: number;
  completionProbability: number;
  riskLevel: MilestoneRiskLevel;
}

export interface MilestoneStrategy {
  milestoneId: number;
  userCardId: number;
  description: string;
  riskLevel: MilestoneRiskLevel;
  amountNeededThisWeek: number;
  amountNeededPerDay: number;
}

function clampProbability(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return Math.round(value * 100) / 100;
}

function safeRounded(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.round(value);
}

function calculateRiskLevel(
  completionProbability: number,
  projectedGap: number,
  daysRemaining: number
): MilestoneRiskLevel {
  if (daysRemaining < 0 && projectedGap > 0) return 'expired';
  if (completionProbability >= 0.95) return 'on_track';
  if (completionProbability >= 0.7) return 'watch';
  return 'at_risk';
}

export function forecastMilestone(
  milestone: MilestoneWithProgress,
  now: Date = new Date()
): MilestoneForecast {
  const threshold = Math.max(milestone.thresholdValue, 1);
  const current = Math.max(milestone.currentValue, 0);
  const remaining = Math.max(threshold - current, 0);

  const elapsedDays = Math.max(differenceInCalendarDays(now, milestone.periodStart) + 1, 1);
  const daysRemaining = differenceInCalendarDays(milestone.periodEnd, now);
  const totalDays = Math.max(differenceInCalendarDays(milestone.periodEnd, milestone.periodStart) + 1, 1);
  const safeDaysRemaining = Math.max(daysRemaining, 1);

  const paceCurrentPerDay = current / elapsedDays;
  const paceRequiredPerDay = remaining > 0 ? remaining / safeDaysRemaining : 0;
  const projectedFinalValue = current + paceCurrentPerDay * Math.max(daysRemaining, 0);
  const projectedGap = Math.max(threshold - projectedFinalValue, 0);

  const probabilityFromPace = paceRequiredPerDay === 0 ? 1 : paceCurrentPerDay / paceRequiredPerDay;
  const probabilityFromGap = threshold === 0 ? 1 : 1 - projectedGap / threshold;
  const completionProbability = clampProbability((probabilityFromPace * 0.7) + (probabilityFromGap * 0.3));
  const riskLevel = calculateRiskLevel(completionProbability, projectedGap, daysRemaining);

  return {
    milestoneId: milestone.id,
    userCardId: milestone.userCardId,
    description: milestone.description,
    currentValue: current,
    thresholdValue: threshold,
    remainingValue: remaining,
    daysRemaining,
    elapsedDays,
    totalDays,
    paceRequiredPerDay,
    paceCurrentPerDay,
    projectedFinalValue,
    projectedGap,
    completionProbability,
    riskLevel,
  };
}

export function buildMilestoneForecasts(
  milestones: MilestoneWithProgress[],
  now: Date = new Date()
): MilestoneForecast[] {
  return milestones
    // Without a known end date any daily target would be made up.
    .filter((item) => !item.isAchieved && !item.periodUnknown)
    .map((item) => forecastMilestone(item, now))
    .sort((a, b) => {
      const priorityWeight = (risk: MilestoneRiskLevel) =>
        risk === 'expired' ? 4 : risk === 'at_risk' ? 3 : risk === 'watch' ? 2 : 0;
      const byRisk = priorityWeight(b.riskLevel) - priorityWeight(a.riskLevel);
      if (byRisk !== 0) return byRisk;
      return a.daysRemaining - b.daysRemaining;
    });
}

export function buildMilestoneStrategies(
  forecasts: MilestoneForecast[],
  options?: { limit?: number }
): MilestoneStrategy[] {
  const limit = Math.max(1, Math.min(options?.limit ?? 3, 10));

  return forecasts
    .filter((item) => item.riskLevel === 'at_risk' || item.riskLevel === 'watch')
    .slice(0, limit)
    .map((item) => {
      const safeDaysRemaining = Math.max(item.daysRemaining, 1);
      const weeklySlices = Math.max(Math.ceil(safeDaysRemaining / 7), 1);
      const amountNeededThisWeek = safeRounded(item.remainingValue / weeklySlices);
      const amountNeededPerDay = safeRounded(item.remainingValue / safeDaysRemaining);

      return {
        milestoneId: item.milestoneId,
        userCardId: item.userCardId,
        description: item.description,
        riskLevel: item.riskLevel,
        amountNeededThisWeek,
        amountNeededPerDay,
      };
    });
}
