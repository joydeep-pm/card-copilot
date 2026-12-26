import type { SearchLandingDiscoveryProgramHealthReport } from '@/analytics/searchLandingDiscoveryProgramHealth';

export interface SearchLandingDiscoveryRolloutPlan {
  generatedAt: string;
  decision: 'hold' | 'stabilize' | 'qa_candidate' | 'full_rollout';
  features: {
    bentoRecentsNearby: boolean;
    exploreDiscovery: boolean;
    premiumTileSystem: boolean;
    rankingPersonalization: boolean;
    motionPolish: boolean;
  };
  blockers: string[];
  actionItems: string[];
  runtimeQaRequired: boolean;
  signoffReady: boolean;
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function buildSearchLandingDiscoveryRolloutPlan(input: {
  health: SearchLandingDiscoveryProgramHealthReport;
  runtimeQaVerified?: boolean;
  motionPolishVerified?: boolean;
  qaSignoffComplete?: boolean;
  now?: Date;
}): SearchLandingDiscoveryRolloutPlan {
  const now = input.now ?? new Date();
  const blockers = input.health.issues
    .filter((issue) => issue.severity === 'error')
    .map((issue) => `${issue.source}: ${issue.message}`);

  const features = {
    bentoRecentsNearby:
      input.health.checks.bentoRecentsNearby === 'pass' || input.health.checks.bentoRecentsNearby === 'warn',
    exploreDiscovery:
      input.health.checks.exploreDiscovery === 'pass' || input.health.checks.exploreDiscovery === 'warn',
    premiumTileSystem:
      input.health.checks.premiumTileSystem === 'pass' || input.health.checks.premiumTileSystem === 'warn',
    rankingPersonalization:
      input.health.checks.rankingPersonalization === 'pass' ||
      input.health.checks.rankingPersonalization === 'warn',
    motionPolish: Boolean(input.motionPolishVerified),
  };

  const runtimeQaRequired = !input.runtimeQaVerified;
  const signoffReady = Boolean(input.runtimeQaVerified && input.motionPolishVerified && input.qaSignoffComplete);

  let decision: SearchLandingDiscoveryRolloutPlan['decision'] = 'full_rollout';
  if (input.health.decision === 'hold') {
    decision = 'hold';
  } else if (runtimeQaRequired) {
    decision = 'stabilize';
  } else if (!features.motionPolish || !input.qaSignoffComplete) {
    decision = 'qa_candidate';
  }

  const actionItems = unique([
    ...input.health.recommendedActions,
    ...(runtimeQaRequired ? ['Capture search landing runtime QA evidence for keyboard/focus/no-results states.'] : []),
    ...(!features.motionPolish ? ['Complete search tile motion and haptic polish before final signoff.'] : []),
    ...(decision === 'full_rollout' ? ['Promote search landing discovery surfaces and monitor ranking-quality drift.'] : []),
  ]);

  return {
    generatedAt: now.toISOString(),
    decision,
    features,
    blockers,
    actionItems,
    runtimeQaRequired,
    signoffReady,
  };
}
