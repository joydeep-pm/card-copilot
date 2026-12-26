import type { RuleVerificationInboxSummary } from '@/remote/parsers/ruleVerificationInboxPlanner';
import type { ParserAdaptationActivationPlan } from '@/remote/parsers/parserAdaptationActivation';

export interface RuleVerificationApplyLoopGateReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  decision: 'advance' | 'review_first' | 'hold';
  checks: {
    inboxSummary: 'pass' | 'warn' | 'fail' | 'missing';
    activationPlan: 'pass' | 'warn' | 'fail' | 'missing';
  };
  issues: { source: 'inbox_summary' | 'activation_plan'; severity: 'warning' | 'error'; message: string }[];
  recommendedActions: string[];
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function buildRuleVerificationApplyLoopGateReport(input: {
  inboxSummary?: RuleVerificationInboxSummary | null;
  activationPlan?: ParserAdaptationActivationPlan | null;
  now?: Date;
}): RuleVerificationApplyLoopGateReport {
  const now = input.now ?? new Date();
  const checks: RuleVerificationApplyLoopGateReport['checks'] = {
    inboxSummary: input.inboxSummary ? 'pass' : 'missing',
    activationPlan: input.activationPlan
      ? input.activationPlan.status === 'ready'
        ? 'pass'
        : 'warn'
      : 'missing',
  };

  const issues: RuleVerificationApplyLoopGateReport['issues'] = [];
  if (!input.inboxSummary) {
    issues.push({ source: 'inbox_summary', severity: 'warning', message: 'Rule-verification inbox summary missing.' });
  } else {
    if (input.inboxSummary.queueCounts.high > 0) {
      issues.push({ source: 'inbox_summary', severity: 'warning', message: `High-priority verification backlog present (${input.inboxSummary.queueCounts.high}).` });
    }
    if (input.inboxSummary.totalCandidates > 0 && input.inboxSummary.topItems.length === 0) {
      issues.push({ source: 'inbox_summary', severity: 'error', message: 'Verification inbox summary has candidates but no ranked top items.' });
    }
  }

  if (!input.activationPlan) {
    issues.push({ source: 'activation_plan', severity: 'warning', message: 'Parser adaptation activation plan missing.' });
  } else {
    if (input.activationPlan.status === 'idle' && (input.inboxSummary?.totalCandidates ?? 0) > 0) {
      issues.push({ source: 'activation_plan', severity: 'warning', message: 'Activation plan is idle while verification candidates exist.' });
    }
    if (input.activationPlan.deferred.some((d) => d.reason === 'low_confidence')) {
      issues.push({ source: 'activation_plan', severity: 'warning', message: 'Low-confidence adaptation items deferred; review parser confidence thresholds.' });
    }
    if (input.activationPlan.activations.some((a) => a.queue === 'immediate' && a.confidence < 0.5)) {
      issues.push({ source: 'activation_plan', severity: 'error', message: 'Immediate activation contains low-confidence items.' });
    }
  }

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarn = issues.some((i) => i.severity === 'warning');
  const decision: RuleVerificationApplyLoopGateReport['decision'] = hasError ? 'hold' : hasWarn ? 'review_first' : 'advance';
  const status: RuleVerificationApplyLoopGateReport['status'] = decision === 'hold' ? 'fail' : decision === 'review_first' ? 'warn' : 'pass';

  const recommendedActions = unique([
    ...(!input.inboxSummary ? ['Generate rule-verification inbox summary before applying parser/rule updates.'] : []),
    ...(!input.activationPlan ? ['Generate parser adaptation activation plan before enabling apply-loop.'] : []),
    ...(input.inboxSummary?.queueCounts.high ? ['Work through high-priority rule-verification items before bulk activation.'] : []),
    ...(input.activationPlan?.deferred.some((d) => d.reason === 'low_confidence') ? ['Add human review for low-confidence adaptation items before promotion.'] : []),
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
