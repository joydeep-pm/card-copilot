import type { PromoLifecycleAuditReport } from '@/remote/connectors/promoLifecycleAudit';

type GateDecision = 'advance' | 'advance_with_caution' | 'hold';

export interface PromoOpsReleaseGateReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  decision: GateDecision;
  checks: {
    promoLifecycleAudit: 'pass' | 'warn' | 'fail' | 'missing';
  };
  issues: { severity: 'warning' | 'error'; key: string; message: string }[];
  recommendedActions: string[];
}

export function buildPromoOpsReleaseGateReport(input: {
  promoLifecycleAudit?: PromoLifecycleAuditReport | null;
  now?: Date;
}): PromoOpsReleaseGateReport {
  const now = input.now ?? new Date();
  const audit = input.promoLifecycleAudit;
  const checks: PromoOpsReleaseGateReport['checks'] = {
    promoLifecycleAudit: audit?.status ?? 'missing',
  };

  const issues: PromoOpsReleaseGateReport['issues'] = [];
  if (!audit) {
    issues.push({ severity: 'warning', key: 'missing_promo_lifecycle_audit', message: 'Promo lifecycle audit report missing.' });
  } else {
    for (const issue of audit.issues) {
      issues.push({
        severity: issue.severity === 'error' ? 'error' : 'warning',
        key: issue.key,
        message: issue.message,
      });
    }
    if (audit.totalPromoEvents > 0 && audit.parsedPromoEvents / Math.max(1, audit.totalPromoEvents) < 0.4) {
      issues.push({
        severity: 'warning',
        key: 'low_promo_parse_share',
        message: `Promo parse share is low (${audit.parsedPromoEvents}/${audit.totalPromoEvents}).`,
      });
    }
  }

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarn = issues.some((i) => i.severity === 'warning');
  const decision: GateDecision = hasError ? 'hold' : hasWarn ? 'advance_with_caution' : 'advance';
  const status: PromoOpsReleaseGateReport['status'] =
    decision === 'hold' ? 'fail' : decision === 'advance_with_caution' ? 'warn' : 'pass';

  const recommendedActions = [...new Set([
    ...(!audit ? ['Generate promo lifecycle audit report before enabling promo-aware recommendation boosts.'] : []),
    ...issues.filter((i) => i.severity === 'error').map((i) => `Resolve promo lifecycle error: ${i.key}.`),
    ...(audit && audit.expiredCount > 0 ? ['Apply promo expiry filtering before surfacing promo boosts in UX.'] : []),
    ...(audit && audit.confidenceBuckets.low > audit.confidenceBuckets.high ? ['Improve promo parsing confidence or restrict promo weighting to higher-confidence offers.'] : []),
  ])];

  return { generatedAt: now.toISOString(), status, decision, checks, issues, recommendedActions };
}

