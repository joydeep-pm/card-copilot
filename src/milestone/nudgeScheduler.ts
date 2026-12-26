import type { MilestoneNudge } from './nudges';
import type { MilestoneRiskLevel } from './forecast';

export type MilestoneNudgeSuppressionReason = 'cooldown' | 'not_worsened';

export interface MilestoneNudgeDeliveryHistory {
  milestoneId: number;
  shownAt: Date | string | number;
  riskLevel: MilestoneRiskLevel;
  projectedGap: number;
}

export interface ScheduleMilestoneNudgesOptions {
  cooldownHours?: number;
  now?: Date;
  allowEscalationByRisk?: boolean;
  allowEscalationByProjectedGapDelta?: number;
  limit?: number;
  history?: MilestoneNudgeDeliveryHistory[];
}

export interface ScheduledMilestoneNudgesResult {
  deliver: MilestoneNudge[];
  suppressed: {
    nudge: MilestoneNudge;
    reason: MilestoneNudgeSuppressionReason;
    previousShownAt: string | null;
  }[];
}

function riskRank(level: MilestoneRiskLevel) {
  if (level === 'expired') return 4;
  if (level === 'at_risk') return 3;
  if (level === 'watch') return 2;
  return 1;
}

function toDate(value: Date | string | number | undefined | null): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function isWithinCooldown(previousShownAt: Date, now: Date, cooldownHours: number) {
  return now.getTime() - previousShownAt.getTime() < cooldownHours * 60 * 60 * 1000;
}

export function scheduleMilestoneNudges(
  nudges: MilestoneNudge[],
  options: ScheduleMilestoneNudgesOptions = {}
): ScheduledMilestoneNudgesResult {
  const cooldownHours = Math.max(1, Math.min(options.cooldownHours ?? 12, 168));
  const now = options.now ?? new Date();
  const allowEscalationByRisk = options.allowEscalationByRisk ?? true;
  const gapDeltaThreshold = Math.max(0, options.allowEscalationByProjectedGapDelta ?? 2000);
  const limitSeed = options.limit ?? nudges.length ?? 1;
  const limit = Math.max(1, Math.min(limitSeed, 10));
  const history = options.history ?? [];

  const historyByMilestoneId = new Map<number, MilestoneNudgeDeliveryHistory>();
  for (const item of history) {
    const existing = historyByMilestoneId.get(item.milestoneId);
    const candidateDate = toDate(item.shownAt);
    const existingDate = existing ? toDate(existing.shownAt) : null;
    if (!candidateDate) continue;
    if (!existingDate || candidateDate > existingDate) {
      historyByMilestoneId.set(item.milestoneId, item);
    }
  }

  const deliver: MilestoneNudge[] = [];
  const suppressed: ScheduledMilestoneNudgesResult['suppressed'] = [];

  for (const nudge of nudges) {
    const prior = historyByMilestoneId.get(nudge.milestoneId);
    if (!prior) {
      deliver.push(nudge);
      if (deliver.length >= limit) break;
      continue;
    }

    const priorDate = toDate(prior.shownAt);
    if (!priorDate || !isWithinCooldown(priorDate, now, cooldownHours)) {
      deliver.push(nudge);
      if (deliver.length >= limit) break;
      continue;
    }

    const riskEscalated = allowEscalationByRisk && riskRank(nudge.riskLevel) > riskRank(prior.riskLevel);
    const gapEscalated = nudge.projectedGap - (prior.projectedGap ?? 0) >= gapDeltaThreshold;

    if (riskEscalated || gapEscalated) {
      deliver.push(nudge);
      if (deliver.length >= limit) break;
      continue;
    }

    suppressed.push({
      nudge,
      reason: nudge.projectedGap <= (prior.projectedGap ?? 0) ? 'not_worsened' : 'cooldown',
      previousShownAt: priorDate.toISOString(),
    });
  }

  return { deliver, suppressed };
}
