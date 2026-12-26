import type { RecommendationExperienceProgramHealthReport } from '@/analytics/recommendationExperienceProgramHealth';

export interface RecommendationExperienceRolloutPlan {
  generatedAt: string;
  phase: 'hold' | 'limited_internal' | 'limited_external' | 'broad_rollout';
  blockers: string[];
  actionItems: string[];
  canIncreaseTraffic: boolean;
}

function unique(values: string[]): string[] { return [...new Set(values.filter(Boolean))]; }

export function buildRecommendationExperienceRolloutPlan(input: {
  health: RecommendationExperienceProgramHealthReport;
  currentTrafficPct?: number;
  now?: Date;
}): RecommendationExperienceRolloutPlan {
  const now = input.now ?? new Date();
  const currentTrafficPct = Math.max(0, Math.min(input.currentTrafficPct ?? 0, 100));
  const blockers = input.health.issues.filter((i) => i.severity === 'error').map((i) => `${i.source}: ${i.message}`);

  let phase: RecommendationExperienceRolloutPlan['phase'];
  if (input.health.decision === 'hold') phase = 'hold';
  else if (input.health.status === 'warn') phase = currentTrafficPct <= 5 ? 'limited_internal' : 'limited_external';
  else phase = 'broad_rollout';

  const actionItems = unique([
    ...input.health.recommendedActions,
    ...(phase === 'limited_internal' ? ['Keep recommendation-experience traffic <=5% and collect typed-query + feedback diagnostics.'] : []),
    ...(phase === 'limited_external' ? ['Cap external rollout and review explainability/feedback metrics before next increase.'] : []),
    ...(phase === 'broad_rollout' ? ['Proceed with staged percentage increases while monitoring portfolio readiness board.'] : []),
  ]);

  return {
    generatedAt: now.toISOString(),
    phase,
    blockers,
    actionItems,
    canIncreaseTraffic: phase === 'broad_rollout' || (phase === 'limited_external' && currentTrafficPct < 25),
  };
}
