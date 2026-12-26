import type { SecurityEnforcementDecision } from '@/security/enforcementGate';

export interface SecurityEnforcementAuditReport {
  totalDecisions: number;
  blockedDecisions: number;
  warningDecisions: number;
  bySurface: Record<string, { total: number; blocked: number; warning: number }>;
  topReasons: { reason: string; count: number }[];
  repeatedBlockers: { reason: string; count: number }[];
  status: 'pass' | 'warn' | 'fail';
  issues: string[];
}

export function buildSecurityEnforcementAuditReport(
  decisions: SecurityEnforcementDecision[],
  options?: { repeatedBlockerThreshold?: number; failBlockedThreshold?: number }
): SecurityEnforcementAuditReport {
  const repeatedBlockerThreshold = Math.max(2, options?.repeatedBlockerThreshold ?? 3);
  const failBlockedThreshold = Math.max(1, options?.failBlockedThreshold ?? 5);
  const bySurface: SecurityEnforcementAuditReport['bySurface'] = {};
  const reasonCounts = new Map<string, number>();
  let blockedDecisions = 0;
  let warningDecisions = 0;

  for (const decision of decisions) {
    if (!bySurface[decision.surface]) {
      bySurface[decision.surface] = { total: 0, blocked: 0, warning: 0 };
    }
    bySurface[decision.surface].total += 1;
    if (!decision.allowed) {
      blockedDecisions += 1;
      bySurface[decision.surface].blocked += 1;
    }
    if (decision.severity === 'warning') {
      warningDecisions += 1;
      bySurface[decision.surface].warning += 1;
    }
    for (const reason of decision.reasons) {
      const trimmed = reason.trim();
      if (!trimmed) continue;
      reasonCounts.set(trimmed, (reasonCounts.get(trimmed) ?? 0) + 1);
    }
  }

  const topReasons = [...reasonCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 10)
    .map(([reason, count]) => ({ reason, count }));

  const repeatedBlockers = topReasons.filter((row) => row.count >= repeatedBlockerThreshold);
  const issues: string[] = [];

  if (blockedDecisions >= failBlockedThreshold) {
    issues.push(`High volume of blocked enforcement decisions (${blockedDecisions}).`);
  }
  if (repeatedBlockers.length > 0) {
    issues.push(`Repeated enforcement blockers detected: ${repeatedBlockers.map((x) => x.reason).join('; ')}.`);
  }

  const status: SecurityEnforcementAuditReport['status'] =
    blockedDecisions >= failBlockedThreshold ? 'fail' : issues.length > 0 || warningDecisions > 0 ? 'warn' : 'pass';

  return {
    totalDecisions: decisions.length,
    blockedDecisions,
    warningDecisions,
    bySurface,
    topReasons,
    repeatedBlockers,
    status,
    issues,
  };
}
