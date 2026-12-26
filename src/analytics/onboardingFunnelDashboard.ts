import type { AnalyticsEvent } from '@/analytics/events';

export interface OnboardingStepFunnelRow {
  step: 1 | 2 | 3 | 4;
  viewed: number;
  ctaClicked: number;
  skipped: number;
  ctaConversionPct: number | null;
  skipRatePct: number | null;
}

export interface OnboardingFunnelDashboardReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  totals: {
    stepViews: number;
    ctaClicks: number;
    skips: number;
    completions: number;
  };
  completionRatePct: number | null;
  steps: OnboardingStepFunnelRow[];
  issues: { severity: 'warning' | 'error'; message: string }[];
  recommendedActions: string[];
}

function pct(n: number, d: number): number | null {
  if (d <= 0) return null;
  return Math.round((n / d) * 1000) / 10;
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function toStep(value: unknown): 1 | 2 | 3 | 4 | null {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return null;
  if (parsed >= 1 && parsed <= 4) return parsed as 1 | 2 | 3 | 4;
  return null;
}

export function buildOnboardingFunnelDashboardReport(input: {
  events: AnalyticsEvent[];
  minViewsForSignal?: number;
  completionWarnBelowPct?: number;
  completionFailBelowPct?: number;
  now?: Date;
}): OnboardingFunnelDashboardReport {
  const now = input.now ?? new Date();
  const minViewsForSignal = Math.max(1, input.minViewsForSignal ?? 5);
  const completionWarnBelowPct = Math.max(0, Math.min(100, input.completionWarnBelowPct ?? 45));
  const completionFailBelowPct = Math.max(0, Math.min(100, input.completionFailBelowPct ?? 20));

  const stepStats: Record<1 | 2 | 3 | 4, { viewed: number; ctaClicked: number; skipped: number }> = {
    1: { viewed: 0, ctaClicked: 0, skipped: 0 },
    2: { viewed: 0, ctaClicked: 0, skipped: 0 },
    3: { viewed: 0, ctaClicked: 0, skipped: 0 },
    4: { viewed: 0, ctaClicked: 0, skipped: 0 },
  };

  let completions = 0;
  for (const event of input.events) {
    if (event.name === 'onboarding_completed') {
      completions += 1;
      continue;
    }
    if (event.name !== 'onboarding_step_viewed'
      && event.name !== 'onboarding_step_cta_clicked'
      && event.name !== 'onboarding_step_skipped') {
      continue;
    }
    const step = toStep(event.payload.step);
    if (!step) continue;
    if (event.name === 'onboarding_step_viewed') stepStats[step].viewed += 1;
    else if (event.name === 'onboarding_step_cta_clicked') stepStats[step].ctaClicked += 1;
    else if (event.name === 'onboarding_step_skipped') stepStats[step].skipped += 1;
  }

  const steps: OnboardingStepFunnelRow[] = ([1, 2, 3, 4] as const).map((step) => ({
    step,
    viewed: stepStats[step].viewed,
    ctaClicked: stepStats[step].ctaClicked,
    skipped: stepStats[step].skipped,
    ctaConversionPct: pct(stepStats[step].ctaClicked, stepStats[step].viewed),
    skipRatePct: pct(stepStats[step].skipped, stepStats[step].viewed),
  }));

  const totals = {
    stepViews: steps.reduce((sum, step) => sum + step.viewed, 0),
    ctaClicks: steps.reduce((sum, step) => sum + step.ctaClicked, 0),
    skips: steps.reduce((sum, step) => sum + step.skipped, 0),
    completions,
  };
  const completionRatePct = pct(completions, stepStats[1].viewed);

  const issues: OnboardingFunnelDashboardReport['issues'] = [];
  if (totals.stepViews < minViewsForSignal) {
    issues.push({
      severity: 'error',
      message: `Low onboarding funnel event volume (${totals.stepViews} step views).`,
    });
  }
  if (completionRatePct != null && completionRatePct < completionFailBelowPct) {
    issues.push({
      severity: 'error',
      message: `Onboarding completion rate is critically low (${completionRatePct}%).`,
    });
  } else if (completionRatePct != null && completionRatePct < completionWarnBelowPct) {
    issues.push({
      severity: 'warning',
      message: `Onboarding completion rate is below target (${completionRatePct}%).`,
    });
  }

  for (const step of steps) {
    if (step.viewed >= minViewsForSignal && step.ctaClicked === 0) {
      issues.push({
        severity: 'warning',
        message: `Step ${step.step} has views but no CTA clicks.`,
      });
    }
    if (step.skipRatePct != null && step.skipRatePct >= 60) {
      issues.push({
        severity: 'warning',
        message: `Step ${step.step} skip rate is high (${step.skipRatePct}%).`,
      });
    }
  }

  const status: OnboardingFunnelDashboardReport['status'] =
    issues.some((issue) => issue.severity === 'error')
      ? 'fail'
      : issues.length > 0
        ? 'warn'
        : 'pass';

  const recommendedActions = unique([
    ...(issues.some((issue) => issue.message.includes('completion rate'))
      ? ['Review onboarding step transitions and CTA hierarchy to improve completion rate.']
      : []),
    ...(issues.some((issue) => issue.message.includes('no CTA clicks'))
      ? ['Inspect step-level CTA copy/placement and interaction tracking for affected onboarding steps.']
      : []),
    ...(issues.some((issue) => issue.message.includes('skip rate'))
      ? ['Revisit trust/value messaging for high-skip onboarding steps before broader rollout.']
      : []),
    ...(issues.some((issue) => issue.message.includes('Low onboarding funnel event volume'))
      ? ['Collect more onboarding traffic samples before making rollout decisions.']
      : []),
  ]);

  return {
    generatedAt: now.toISOString(),
    status,
    totals,
    completionRatePct,
    steps,
    issues,
    recommendedActions,
  };
}
