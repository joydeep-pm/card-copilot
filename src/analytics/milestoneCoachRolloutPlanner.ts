import type { MilestoneCoachReleaseGateReport } from '@/analytics/milestoneCoachReleaseGate';

export interface MilestoneCoachRolloutPlan {
  generatedAt: string;
  decision: 'hold' | 'insights_only' | 'track_and_nudge_limited' | 'full_coach';
  features: { forecastInsights: boolean; strategyActions: boolean; nudges: boolean; experiments: boolean };
  blockers: string[];
  actionItems: string[];
}

function unique(values: string[]): string[] { return [...new Set(values.filter(Boolean))]; }

export function buildMilestoneCoachRolloutPlan(input: { gate: MilestoneCoachReleaseGateReport; now?: Date }): MilestoneCoachRolloutPlan {
  const now = input.now ?? new Date();
  const blockers = input.gate.issues.filter((i) => i.severity === 'error').map((i) => `${i.source}: ${i.message}`);

  let decision: MilestoneCoachRolloutPlan['decision'];
  if (input.gate.decision === 'hold') decision = 'hold';
  else if (input.gate.checks.actionPlan !== 'pass') decision = 'insights_only';
  else if (input.gate.checks.nudgeScheduling !== 'pass' || input.gate.checks.experimentsProgram !== 'pass') decision = 'track_and_nudge_limited';
  else decision = 'full_coach';

  const features = {
    forecastInsights: decision !== 'hold',
    strategyActions: decision === 'track_and_nudge_limited' || decision === 'full_coach',
    nudges: decision === 'track_and_nudge_limited' || decision === 'full_coach',
    experiments: decision === 'full_coach',
  };

  const actionItems = unique([
    ...input.gate.recommendedActions,
    ...(decision === 'insights_only' ? ['Ship forecast insights first; gate strategy/nudges until action plan quality is stable.'] : []),
    ...(decision === 'track_and_nudge_limited' ? ['Enable strategy + nudges to a limited cohort while experiment/dispatch health improves.'] : []),
    ...(decision === 'full_coach' ? ['Proceed with milestone coach broad rollout and monitor milestone + experiment program health.'] : []),
  ]);

  return { generatedAt: now.toISOString(), decision, features, blockers, actionItems };
}
