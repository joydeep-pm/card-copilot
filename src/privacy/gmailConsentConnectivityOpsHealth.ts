import type { GmailSyncHealthSummary } from '@/remote/connectors/gmailSyncHealth';
import type { GmailSyncOpsReleaseGateReport } from '@/remote/connectors/gmailSyncOpsReleaseGate';
import type { ConsentCenterStatus } from '@/privacy/consentCenterStatus';

export interface GmailConsentConnectivityOpsHealthReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  checks: {
    consentCenter: 'pass' | 'warn' | 'fail' | 'missing';
    gmailSyncHealth: 'pass' | 'warn' | 'fail' | 'missing';
    gmailSyncOpsGate: 'pass' | 'warn' | 'fail' | 'missing';
    incrementalMode: 'pass' | 'warn' | 'missing';
  };
  issues: {
    source: 'consent_center' | 'gmail_sync_health' | 'gmail_sync_ops_gate' | 'gmail_incremental_mode';
    severity: 'warning' | 'error';
    message: string;
  }[];
  recommendedActions: string[];
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function consentCheck(status: ConsentCenterStatus): 'pass' | 'warn' | 'fail' {
  const gmail = status.gmailDataAccess;
  if (gmail.status === 'disabled') return 'warn';
  if (gmail.status === 'blocked') return 'warn';
  return gmail.effective ? 'pass' : 'warn';
}

function syncHealthCheck(summary: GmailSyncHealthSummary): 'pass' | 'warn' | 'fail' {
  return summary.severity === 'error' ? 'fail' : summary.severity === 'warning' ? 'warn' : 'pass';
}

export function buildGmailConsentConnectivityOpsHealthReport(input: {
  consentCenter?: ConsentCenterStatus | null;
  gmailSyncHealth?: GmailSyncHealthSummary | null;
  gmailSyncOpsGate?: GmailSyncOpsReleaseGateReport | null;
  now?: Date;
}): GmailConsentConnectivityOpsHealthReport {
  const now = input.now ?? new Date();
  const checks: GmailConsentConnectivityOpsHealthReport['checks'] = {
    consentCenter: input.consentCenter ? consentCheck(input.consentCenter) : 'missing',
    gmailSyncHealth: input.gmailSyncHealth ? syncHealthCheck(input.gmailSyncHealth) : 'missing',
    gmailSyncOpsGate: input.gmailSyncOpsGate?.status ?? 'missing',
    incrementalMode: !input.gmailSyncHealth?.incrementalMode
      ? 'missing'
      : input.gmailSyncHealth.incrementalMode.degraded
        ? 'warn'
        : 'pass',
  };

  const issues: GmailConsentConnectivityOpsHealthReport['issues'] = [];

  if (!input.consentCenter) {
    issues.push({ source: 'consent_center', severity: 'warning', message: 'Consent center snapshot missing.' });
  } else {
    const gmail = input.consentCenter.gmailDataAccess;
    if (gmail.status === 'disabled') {
      issues.push({ source: 'consent_center', severity: 'warning', message: 'Gmail consent is off.' });
    }
    if (gmail.status === 'blocked') {
      issues.push({ source: 'consent_center', severity: 'warning', message: `Gmail consent enabled but blocked (${gmail.reason ?? 'unknown'}).` });
    }
  }

  if (!input.gmailSyncHealth) {
    issues.push({ source: 'gmail_sync_health', severity: 'warning', message: 'Gmail sync health summary missing.' });
  } else {
    for (const issue of input.gmailSyncHealth.issues) {
      if (issue.severity === 'info') continue;
      issues.push({ source: 'gmail_sync_health', severity: issue.severity === 'error' ? 'error' : 'warning', message: issue.message });
    }
    if (input.gmailSyncHealth.incrementalMode?.degraded) {
      issues.push({
        source: 'gmail_incremental_mode',
        severity: 'warning',
        message: `Incremental mode degraded from ${input.gmailSyncHealth.incrementalMode.requestedMode} to ${input.gmailSyncHealth.incrementalMode.activeMode}.`,
      });
    }
  }

  if (!input.gmailSyncOpsGate) {
    issues.push({ source: 'gmail_sync_ops_gate', severity: 'warning', message: 'Gmail sync ops gate report missing.' });
  } else {
    for (const issue of input.gmailSyncOpsGate.issues) {
      issues.push({ source: 'gmail_sync_ops_gate', severity: issue.severity, message: issue.message });
    }
  }

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarn = issues.some((i) => i.severity === 'warning');
  const status: GmailConsentConnectivityOpsHealthReport['status'] = hasError ? 'fail' : hasWarn ? 'warn' : 'pass';

  const recommendedActions = unique([
    ...(!input.consentCenter ? ['Generate consent-center status snapshot before Gmail rollout checks.'] : []),
    ...(!input.gmailSyncHealth ? ['Generate Gmail sync health summary before enabling Gmail automations.'] : []),
    ...(!input.gmailSyncOpsGate ? ['Generate Gmail sync ops release gate report before widening Gmail access rollout.'] : []),
    ...(input.consentCenter?.gmailDataAccess.status === 'blocked'
      ? ['Reconnect Gmail OAuth session or disable consent until connection is restored.']
      : []),
    ...(input.gmailSyncOpsGate?.decision === 'pause_and_fix'
      ? ['Pause Gmail background sync rollout and resolve gate errors first.']
      : []),
    ...(input.gmailSyncHealth?.incrementalMode?.degraded
      ? ['Resolve Gmail incremental mode fallback prerequisites (history ID/watch/scope) before history-cursor rollout.']
      : []),
  ]);

  return {
    generatedAt: now.toISOString(),
    status,
    checks,
    issues,
    recommendedActions,
  };
}
