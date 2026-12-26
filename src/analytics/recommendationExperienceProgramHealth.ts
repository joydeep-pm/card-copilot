import type { RecommendationModelOpsHealthReport } from '@/recommendation/recommendationModelOpsHealth';
import type { TypedQueryIntentAuditReport } from '@/ui/components/typedQueryIntentAudit';
import type { PostTransactionFeedbackOpsHealthReport } from '@/hooks/postTransactionFeedbackOpsHealth';
import type { RuleVerificationApplyLoopGateReport } from '@/remote/parsers/ruleVerificationApplyLoopGate';

export interface RecommendationExplainabilityOpsSnapshot {
  status: 'pass' | 'warn' | 'fail';
  sampleCount: number;
  coveragePct: number;
  issues: { severity: 'warning' | 'error'; message: string }[];
}

export interface RecommendationExperienceProgramHealthReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  decision: 'promote' | 'promote_with_caution' | 'hold';
  checks: {
    recommendationModel: 'pass' | 'warn' | 'fail' | 'missing';
    typedQueryAudit: 'pass' | 'warn' | 'fail' | 'missing';
    postTransactionFeedback: 'pass' | 'warn' | 'fail' | 'missing';
    ruleVerificationApplyLoop: 'pass' | 'warn' | 'fail' | 'missing';
    explainability: 'pass' | 'warn' | 'fail' | 'missing';
  };
  issues: {
    source:
      | 'recommendation_model'
      | 'typed_query_audit'
      | 'post_transaction_feedback'
      | 'rule_verification_apply_loop'
      | 'explainability';
    severity: 'warning' | 'error';
    message: string;
  }[];
  recommendedActions: string[];
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function buildRecommendationExperienceProgramHealthReport(input: {
  recommendationModel?: RecommendationModelOpsHealthReport | null;
  typedQueryAudit?: TypedQueryIntentAuditReport | null;
  postTransactionFeedback?: PostTransactionFeedbackOpsHealthReport | null;
  ruleVerificationApplyLoop?: RuleVerificationApplyLoopGateReport | null;
  explainability?: RecommendationExplainabilityOpsSnapshot | null;
  now?: Date;
}): RecommendationExperienceProgramHealthReport {
  const now = input.now ?? new Date();
  const checks: RecommendationExperienceProgramHealthReport['checks'] = {
    recommendationModel: input.recommendationModel?.status ?? 'missing',
    typedQueryAudit: input.typedQueryAudit?.status ?? 'missing',
    postTransactionFeedback: input.postTransactionFeedback?.status ?? 'missing',
    ruleVerificationApplyLoop: input.ruleVerificationApplyLoop?.status ?? 'missing',
    explainability: input.explainability?.status ?? 'missing',
  };

  const issues: RecommendationExperienceProgramHealthReport['issues'] = [];

  if (!input.recommendationModel) {
    issues.push({ source: 'recommendation_model', severity: 'warning', message: 'Recommendation model ops health report missing.' });
  } else {
    for (const issue of input.recommendationModel.issues) {
      issues.push({ source: 'recommendation_model', severity: issue.severity, message: issue.message });
    }
  }

  if (!input.typedQueryAudit) {
    issues.push({ source: 'typed_query_audit', severity: 'warning', message: 'Typed-query intent audit report missing.' });
  } else {
    for (const issue of input.typedQueryAudit.issues) {
      issues.push({ source: 'typed_query_audit', severity: issue.severity, message: issue.message });
    }
  }

  if (!input.postTransactionFeedback) {
    issues.push({ source: 'post_transaction_feedback', severity: 'warning', message: 'Post-transaction feedback ops health report missing.' });
  } else {
    for (const issue of input.postTransactionFeedback.issues) {
      issues.push({ source: 'post_transaction_feedback', severity: issue.severity, message: issue.message });
    }
  }

  if (!input.ruleVerificationApplyLoop) {
    issues.push({ source: 'rule_verification_apply_loop', severity: 'warning', message: 'Rule-verification apply-loop gate report missing.' });
  } else {
    for (const issue of input.ruleVerificationApplyLoop.issues) {
      issues.push({ source: 'rule_verification_apply_loop', severity: issue.severity, message: issue.message });
    }
  }

  if (!input.explainability) {
    issues.push({ source: 'explainability', severity: 'warning', message: 'Recommendation explainability coverage snapshot missing.' });
  } else {
    for (const issue of input.explainability.issues) {
      issues.push({ source: 'explainability', severity: issue.severity, message: issue.message });
    }
    if (input.explainability.sampleCount > 0 && input.explainability.coveragePct < 0.75) {
      issues.push({ source: 'explainability', severity: 'warning', message: `Explainability field coverage is low (${Math.round(input.explainability.coveragePct * 100)}%).` });
    }
  }

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarn = issues.some((i) => i.severity === 'warning');
  const decision: RecommendationExperienceProgramHealthReport['decision'] = hasError
    ? 'hold'
    : hasWarn
      ? 'promote_with_caution'
      : 'promote';
  const status: RecommendationExperienceProgramHealthReport['status'] =
    decision === 'hold' ? 'fail' : decision === 'promote_with_caution' ? 'warn' : 'pass';

  const recommendedActions = unique([
    ...(checks.typedQueryAudit !== 'pass' ? ['Tune typed-query UX/parser examples before broad rollout of typed search shortcuts.'] : []),
    ...(checks.postTransactionFeedback !== 'pass' ? ['Stabilize post-transaction feedback gating before increasing trigger frequency.'] : []),
    ...(checks.ruleVerificationApplyLoop !== 'pass' ? ['Review rule-verification/apply-loop backlog and activation safety before promoting parser updates.'] : []),
    ...(checks.explainability !== 'pass' ? ['Improve recommendation explainability field coverage and payload consistency.'] : []),
    ...issues.filter((i) => i.severity === 'error').map((i) => `Resolve recommendation experience blocker: ${i.source.replaceAll('_', ' ')}.`),
  ]);

  return { generatedAt: now.toISOString(), status, decision, checks, issues, recommendedActions };
}
