import type { RecommendationConfidenceCalibrationReport } from '@/recommendation/confidenceCalibration';
import type { RuleVersionRegistryReport } from '@/recommendation/ruleVersionRegistry';

export interface RecommendationModelOpsHealthReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  decision: 'promote' | 'promote_with_caution' | 'hold';
  checks: {
    confidenceCalibration: 'pass' | 'warn' | 'fail' | 'missing';
    ruleVersionRegistry: 'pass' | 'warn' | 'fail' | 'missing';
  };
  issues: { source: 'confidence_calibration' | 'rule_version_registry'; severity: 'warning' | 'error'; message: string }[];
  recommendedActions: string[];
}

export function buildRecommendationModelOpsHealthReport(input: {
  confidenceCalibration?: RecommendationConfidenceCalibrationReport | null;
  ruleVersionRegistry?: RuleVersionRegistryReport | null;
  now?: Date;
  ruleChangeWarnAbove?: number;
  ruleChangeFailAbove?: number;
}): RecommendationModelOpsHealthReport {
  const now = input.now ?? new Date();
  const ruleChangeWarnAbove = Math.max(1, input.ruleChangeWarnAbove ?? 5);
  const ruleChangeFailAbove = Math.max(ruleChangeWarnAbove + 1, input.ruleChangeFailAbove ?? 20);

  const checks: RecommendationModelOpsHealthReport['checks'] = {
    confidenceCalibration: input.confidenceCalibration?.status ?? 'missing',
    ruleVersionRegistry: input.ruleVersionRegistry ? 'pass' : 'missing',
  };
  const issues: RecommendationModelOpsHealthReport['issues'] = [];

  if (!input.confidenceCalibration) {
    issues.push({ source: 'confidence_calibration', severity: 'warning', message: 'Confidence calibration report missing.' });
  } else {
    for (const msg of input.confidenceCalibration.issues) {
      issues.push({
        source: 'confidence_calibration',
        severity: msg.toLowerCase().includes('poor') ? 'error' : 'warning',
        message: msg,
      });
    }
  }

  if (!input.ruleVersionRegistry) {
    issues.push({ source: 'rule_version_registry', severity: 'warning', message: 'Rule version registry report missing.' });
    checks.ruleVersionRegistry = 'missing';
  } else {
    const changedCount = input.ruleVersionRegistry.changedCards.length;
    if (input.ruleVersionRegistry.snapshots < 2) {
      issues.push({ source: 'rule_version_registry', severity: 'warning', message: 'Rule version registry has fewer than 2 snapshots.' });
      checks.ruleVersionRegistry = 'warn';
    }
    if (changedCount >= ruleChangeFailAbove) {
      issues.push({ source: 'rule_version_registry', severity: 'error', message: `Large rule drift detected (${changedCount} changed cards).` });
      checks.ruleVersionRegistry = 'fail';
    } else if (changedCount >= ruleChangeWarnAbove) {
      issues.push({ source: 'rule_version_registry', severity: 'warning', message: `Elevated rule drift detected (${changedCount} changed cards).` });
      checks.ruleVersionRegistry = 'warn';
    }
  }

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarn = issues.some((i) => i.severity === 'warning');
  const decision: RecommendationModelOpsHealthReport['decision'] = hasError
    ? 'hold'
    : hasWarn
      ? 'promote_with_caution'
      : 'promote';
  const status: RecommendationModelOpsHealthReport['status'] =
    decision === 'hold' ? 'fail' : decision === 'promote_with_caution' ? 'warn' : 'pass';

  const recommendedActions = [...new Set([
    ...issues.filter((i) => i.source === 'confidence_calibration' && i.severity === 'error').map(() => 'Recalibrate recommendation confidence bands before rollout.'),
    ...issues.filter((i) => i.source === 'rule_version_registry' && i.severity === 'error').map(() => 'Review rule snapshot diff and validate changed-card rules before rollout.'),
    ...(input.ruleVersionRegistry && input.ruleVersionRegistry.changedCards.length > 0
      ? ['Export changed-card rule diff summary for reviewer sign-off.']
      : []),
  ])];

  return { generatedAt: now.toISOString(), status, decision, checks, issues, recommendedActions };
}

