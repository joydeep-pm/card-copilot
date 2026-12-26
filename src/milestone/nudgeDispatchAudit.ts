import type { MilestoneNudge } from '@/milestone/nudges';
import type { MilestoneRiskLevel } from '@/milestone/forecast';
import type { ScheduledMilestoneNudgesResult } from '@/milestone/nudgeScheduler';

export type MilestoneNudgeDispatchPriority = 'high' | 'medium' | 'low';

export interface NudgeDispatchAuditSummary {
  generatedAt: number;
  delivered: number;
  suppressed: number;
  deliverByRisk: Record<MilestoneRiskLevel, number>;
  deliverByPriority: Record<MilestoneNudgeDispatchPriority, number>;
  suppressionReasons: Record<'cooldown' | 'not_worsened', number>;
  topDelivered: Pick<MilestoneNudge, 'milestoneId' | 'userCardId' | 'cardName' | 'riskLevel' | 'reason' | 'projectedGap'>[];
  status: 'pass' | 'warn';
  issues: string[];
}

function initRiskCounts(): Record<MilestoneRiskLevel, number> {
  return { on_track: 0, watch: 0, at_risk: 0, expired: 0 };
}

function initPriorityCounts(): Record<MilestoneNudgeDispatchPriority, number> {
  return { high: 0, medium: 0, low: 0 };
}

function dispatchPriorityForNudge(nudge: MilestoneNudge): MilestoneNudgeDispatchPriority {
  if (nudge.riskLevel === 'expired') return 'high';
  if (nudge.riskLevel === 'at_risk') return nudge.daysRemaining <= 3 ? 'high' : 'medium';
  if (nudge.riskLevel === 'watch') return 'low';
  return 'low';
}

export function buildNudgeDispatchAuditSummary(
  result: ScheduledMilestoneNudgesResult,
  options?: { topDeliveredLimit?: number; minDeliveredWarn?: number }
): NudgeDispatchAuditSummary {
  const topDeliveredLimit = Math.max(1, Math.min(options?.topDeliveredLimit ?? 5, 20));
  const minDeliveredWarn = Math.max(0, options?.minDeliveredWarn ?? 1);
  const deliverByRisk = initRiskCounts();
  const deliverByPriority = initPriorityCounts();
  const suppressionReasons: NudgeDispatchAuditSummary['suppressionReasons'] = { cooldown: 0, not_worsened: 0 };

  for (const nudge of result.deliver) {
    deliverByRisk[nudge.riskLevel] += 1;
    deliverByPriority[dispatchPriorityForNudge(nudge)] += 1;
  }
  for (const item of result.suppressed) {
    suppressionReasons[item.reason] += 1;
  }

  const issues: string[] = [];
  if (result.deliver.length <= minDeliveredWarn && result.suppressed.length > 0) {
    issues.push('Most milestone nudges were suppressed; review cooldown and escalation thresholds.');
  }
  if (suppressionReasons.cooldown > result.deliver.length && suppressionReasons.cooldown >= 3) {
    issues.push('Cooldown suppressions exceed delivered nudges; consider dispatch cadence tuning.');
  }

  return {
    generatedAt: Date.now(),
    delivered: result.deliver.length,
    suppressed: result.suppressed.length,
    deliverByRisk,
    deliverByPriority,
    suppressionReasons,
    topDelivered: result.deliver.slice(0, topDeliveredLimit).map((n) => ({
      milestoneId: n.milestoneId,
      userCardId: n.userCardId,
      cardName: n.cardName,
      riskLevel: n.riskLevel,
      reason: n.reason,
      projectedGap: n.projectedGap,
    })),
    status: issues.length > 0 ? 'warn' : 'pass',
    issues,
  };
}
