import type { OnboardingActivationProgramHealthReport } from '@/analytics/onboardingActivationProgramHealth';

export interface OnboardingActivationRolloutPlan {
  generatedAt: string;
  decision: 'hold' | 'stabilize' | 'qa_candidate' | 'full_rollout';
  features: {
    valueHero: boolean;
    cardArsenal: boolean;
    trustPermissionPriming: boolean;
    completionPolish: boolean;
    stepFunnelInstrumentation: boolean;
    hapticsPolish: boolean;
  };
  blockers: string[];
  actionItems: string[];
  runtimeQaRequired: boolean;
  signoffReady: boolean;
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function buildOnboardingActivationRolloutPlan(input: {
  health: OnboardingActivationProgramHealthReport;
  runtimeQaVerified?: boolean;
  hapticsPolishVerified?: boolean;
  qaSignoffComplete?: boolean;
  now?: Date;
}): OnboardingActivationRolloutPlan {
  const now = input.now ?? new Date();
  const blockers = input.health.issues
    .filter((issue) => issue.severity === 'error')
    .map((issue) => `${issue.source}: ${issue.message}`);

  const features = {
    valueHero: input.health.checks.valueHero === 'pass' || input.health.checks.valueHero === 'warn',
    cardArsenal: input.health.checks.cardArsenal === 'pass' || input.health.checks.cardArsenal === 'warn',
    trustPermissionPriming:
      input.health.checks.trustPermissionPriming === 'pass' || input.health.checks.trustPermissionPriming === 'warn',
    completionPolish: input.health.checks.completionPolish === 'pass' || input.health.checks.completionPolish === 'warn',
    stepFunnelInstrumentation:
      input.health.checks.stepFunnelInstrumentation === 'pass' || input.health.checks.stepFunnelInstrumentation === 'warn',
    hapticsPolish: Boolean(input.hapticsPolishVerified),
  };

  const runtimeQaRequired = !input.runtimeQaVerified;
  const signoffReady = Boolean(input.runtimeQaVerified && input.hapticsPolishVerified && input.qaSignoffComplete);

  let decision: OnboardingActivationRolloutPlan['decision'] = 'full_rollout';
  if (input.health.decision === 'hold') {
    decision = 'hold';
  } else if (runtimeQaRequired) {
    decision = 'stabilize';
  } else if (!features.stepFunnelInstrumentation || !features.hapticsPolish || !input.qaSignoffComplete) {
    decision = 'qa_candidate';
  }

  const actionItems = unique([
    ...input.health.recommendedActions,
    ...(runtimeQaRequired ? ['Capture onboarding runtime QA evidence on small-screen Android before promotion.'] : []),
    ...(!features.stepFunnelInstrumentation
      ? ['Wire onboarding step-funnel analytics events for all transitions and exits.']
      : []),
    ...(!features.hapticsPolish ? ['Validate onboarding haptic cadence across CTA/selection moments.'] : []),
    ...(decision === 'full_rollout' ? ['Promote onboarding activation flow to full rollout and monitor completion funnel.'] : []),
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
