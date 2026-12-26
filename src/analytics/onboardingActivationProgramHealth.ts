import type { OnboardingFunnelDashboardReport } from '@/analytics/onboardingFunnelDashboard';
import type { OnboardingValueHeroOptimizationReport } from '@/analytics/onboardingValueHeroOptimization';

export interface OnboardingActivationProgramHealthReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  decision: 'rollout' | 'rollout_limited' | 'hold';
  checks: {
    valueHero: 'pass' | 'warn' | 'fail' | 'missing';
    cardArsenal: 'pass' | 'warn' | 'fail' | 'missing';
    trustPermissionPriming: 'pass' | 'warn' | 'fail' | 'missing';
    completionPolish: 'pass' | 'warn' | 'fail' | 'missing';
    stepFunnelInstrumentation: 'pass' | 'warn' | 'fail' | 'missing';
  };
  issues: {
    source: 'value_hero' | 'card_arsenal' | 'trust_permission_priming' | 'completion_polish' | 'step_funnel_instrumentation';
    severity: 'warning' | 'error';
    message: string;
  }[];
  recommendedActions: string[];
}

interface HealthCheckInput {
  status: 'pass' | 'warn' | 'fail';
  issues?: { severity: 'warning' | 'error'; message: string }[];
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function buildOnboardingActivationProgramHealthReport(input: {
  valueHero?: HealthCheckInput | null;
  valueHeroOptimization?: OnboardingValueHeroOptimizationReport | null;
  cardArsenal?: HealthCheckInput | null;
  trustPermissionPriming?: HealthCheckInput | null;
  completionPolish?: HealthCheckInput | null;
  stepFunnelInstrumentation?: HealthCheckInput | null;
  stepFunnelDashboard?: OnboardingFunnelDashboardReport | null;
  now?: Date;
}): OnboardingActivationProgramHealthReport {
  const now = input.now ?? new Date();
  const stepFunnelStatus = input.stepFunnelInstrumentation?.status ?? input.stepFunnelDashboard?.status ?? 'missing';
  const checks: OnboardingActivationProgramHealthReport['checks'] = {
    valueHero: input.valueHero?.status ?? input.valueHeroOptimization?.status ?? 'missing',
    cardArsenal: input.cardArsenal?.status ?? 'missing',
    trustPermissionPriming: input.trustPermissionPriming?.status ?? 'missing',
    completionPolish: input.completionPolish?.status ?? 'missing',
    stepFunnelInstrumentation: stepFunnelStatus,
  };

  const issues: OnboardingActivationProgramHealthReport['issues'] = [];

  const appendIssues = (
    source: OnboardingActivationProgramHealthReport['issues'][number]['source'],
    label: string,
    value?: HealthCheckInput | null,
  ) => {
    if (!value) {
      issues.push({ source, severity: 'warning', message: `${label} health report missing.` });
      return;
    }
    (value.issues ?? []).forEach((issue) => {
      issues.push({ source, severity: issue.severity, message: issue.message });
    });
  };

  if (input.valueHero) {
    appendIssues('value_hero', 'Onboarding value hero', input.valueHero);
  } else if (input.valueHeroOptimization) {
    input.valueHeroOptimization.issues.forEach((issue) => {
      issues.push({
        source: 'value_hero',
        severity: issue.severity,
        message: issue.message,
      });
    });
  } else {
    appendIssues('value_hero', 'Onboarding value hero', null);
  }
  appendIssues('card_arsenal', 'Onboarding card arsenal', input.cardArsenal);
  appendIssues('trust_permission_priming', 'Onboarding trust-permission priming', input.trustPermissionPriming);
  appendIssues('completion_polish', 'Onboarding completion polish', input.completionPolish);
  if (input.stepFunnelInstrumentation) {
    appendIssues('step_funnel_instrumentation', 'Onboarding step-funnel instrumentation', input.stepFunnelInstrumentation);
  } else if (input.stepFunnelDashboard) {
    input.stepFunnelDashboard.issues.forEach((issue) => {
      issues.push({
        source: 'step_funnel_instrumentation',
        severity: issue.severity,
        message: issue.message,
      });
    });
  } else {
    appendIssues('step_funnel_instrumentation', 'Onboarding step-funnel instrumentation', null);
  }

  const hasFailCheck = Object.values(checks).some((value) => value === 'fail');
  const hasError = issues.some((issue) => issue.severity === 'error');
  const hasWarnLike = Object.values(checks).some((value) => value === 'warn' || value === 'missing') || issues.some((issue) => issue.severity === 'warning');

  const decision: OnboardingActivationProgramHealthReport['decision'] = hasError || hasFailCheck
    ? 'hold'
    : hasWarnLike
      ? 'rollout_limited'
      : 'rollout';

  const status: OnboardingActivationProgramHealthReport['status'] = decision === 'hold'
    ? 'fail'
    : decision === 'rollout_limited'
      ? 'warn'
      : 'pass';

  const recommendedActions = unique([
    ...(checks.valueHero !== 'pass' ? ['Polish onboarding value hero hierarchy and runtime legibility before broader rollout.'] : []),
    ...(checks.cardArsenal !== 'pass' ? ['Stabilize card-arsenal visual stack interactions across small Android viewports.'] : []),
    ...(checks.trustPermissionPriming !== 'pass' ? ['Clarify trust-first permission priming copy and deferred-consent flow consistency.'] : []),
    ...(checks.completionPolish !== 'pass' ? ['Tighten onboarding completion screen density and CTA rhythm for premium handoff.'] : []),
    ...(checks.stepFunnelInstrumentation !== 'pass' ? ['Restore step-funnel instrumentation coverage before assessing activation lift.'] : []),
  ]);

  return {
    generatedAt: now.toISOString(),
    status,
    decision,
    checks,
    issues,
    recommendedActions,
  };
}
