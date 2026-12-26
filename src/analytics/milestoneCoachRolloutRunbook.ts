import type { MilestoneCoachRolloutPlan } from '@/analytics/milestoneCoachRolloutPlanner';

export interface MilestoneCoachRolloutRunbook {
  generatedAt: string;
  rolloutTrack: 'hold' | 'insights' | 'limited_coach' | 'full_coach';
  featureChecklist: { key: 'forecastInsights' | 'strategyActions' | 'nudges' | 'experiments'; enabled: boolean; note: string }[];
  qaScenarios: string[];
  stopConditions: string[];
  actionItems: string[];
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function buildMilestoneCoachRolloutRunbook(input: {
  plan: MilestoneCoachRolloutPlan;
  now?: Date;
}): MilestoneCoachRolloutRunbook {
  const now = input.now ?? new Date();
  const decision = input.plan.decision;
  const rolloutTrack: MilestoneCoachRolloutRunbook['rolloutTrack'] =
    decision === 'hold' ? 'hold' : decision === 'insights_only' ? 'insights' : decision === 'track_and_nudge_limited' ? 'limited_coach' : 'full_coach';

  const featureChecklist: MilestoneCoachRolloutRunbook['featureChecklist'] = [
    { key: 'forecastInsights', enabled: input.plan.features.forecastInsights, note: 'Forecast health + backtest trend must remain stable.' },
    { key: 'strategyActions', enabled: input.plan.features.strategyActions, note: 'Action plans should map to measurable spend decisions.' },
    { key: 'nudges', enabled: input.plan.features.nudges, note: 'Dispatch cadence and suppression rules must avoid alert fatigue.' },
    { key: 'experiments', enabled: input.plan.features.experiments, note: 'Experiment telemetry coverage and guardrails required before broad enablement.' },
  ];

  const qaScenarios = unique([
    'Forecast at-risk milestone transitions and summary card rendering',
    'Track action updates progress and nudge eligibility recalculation',
    ...(input.plan.features.nudges ? ['Nudge cooldown, timing window, and dismissal persistence'] : []),
    ...(input.plan.features.experiments ? ['Variant assignment consistency and telemetry payload completeness'] : []),
  ]);

  const stopConditions = unique([
    ...input.plan.blockers,
    'Milestone forecast confidence drops or risk false alarms spike.',
    'Nudge dispatch failures increase or experiment telemetry regresses.',
  ]);

  return {
    generatedAt: now.toISOString(),
    rolloutTrack,
    featureChecklist,
    qaScenarios,
    stopConditions,
    actionItems: unique(input.plan.actionItems),
  };
}
