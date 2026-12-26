import type { GmailConsentConnectivityOpsHealthReport } from '@/privacy/gmailConsentConnectivityOpsHealth';
import type { DataControlsOpsHealthReport } from '@/privacy/dataControlsOpsHealth';
import type { GmailSyncOpsReleaseGateReport } from '@/remote/connectors/gmailSyncOpsReleaseGate';
import type { SmsIngestionOpsHealthReport } from '@/remote/connectors/smsIngestionOpsHealth';
import type { PromoOpsReleaseGateReport } from '@/remote/connectors/promoOpsReleaseGate';

export interface ConsentIngestionProgramHealthReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  decision: 'rollout' | 'rollout_limited' | 'hold';
  checks: {
    gmailConsentConnectivity: 'pass' | 'warn' | 'fail' | 'missing';
    dataControls: 'pass' | 'warn' | 'fail' | 'missing';
    gmailSyncOps: 'pass' | 'warn' | 'fail' | 'missing';
    smsIngestion: 'pass' | 'warn' | 'fail' | 'missing';
    promoLifecycle: 'pass' | 'warn' | 'fail' | 'missing';
  };
  issues: { source: 'gmail_consent_connectivity' | 'data_controls' | 'gmail_sync_ops' | 'sms_ingestion' | 'promo_lifecycle'; severity: 'warning' | 'error'; message: string }[];
  recommendedActions: string[];
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function buildConsentIngestionProgramHealthReport(input: {
  gmailConsentConnectivity?: GmailConsentConnectivityOpsHealthReport | null;
  dataControls?: DataControlsOpsHealthReport | null;
  gmailSyncOps?: GmailSyncOpsReleaseGateReport | null;
  smsIngestion?: SmsIngestionOpsHealthReport | null;
  promoLifecycle?: PromoOpsReleaseGateReport | null;
  now?: Date;
}): ConsentIngestionProgramHealthReport {
  const now = input.now ?? new Date();
  const checks: ConsentIngestionProgramHealthReport['checks'] = {
    gmailConsentConnectivity: input.gmailConsentConnectivity?.status ?? 'missing',
    dataControls: input.dataControls?.status ?? 'missing',
    gmailSyncOps: input.gmailSyncOps?.status ?? 'missing',
    smsIngestion: input.smsIngestion?.status ?? 'missing',
    promoLifecycle: input.promoLifecycle?.status ?? 'missing',
  };
  const issues: ConsentIngestionProgramHealthReport['issues'] = [];

  const pushMissing = (source: ConsentIngestionProgramHealthReport['issues'][number]['source'], label: string) => {
    issues.push({ source, severity: 'warning', message: `${label} report missing.` });
  };

  if (!input.gmailConsentConnectivity) pushMissing('gmail_consent_connectivity', 'Gmail consent/connectivity ops health');
  else input.gmailConsentConnectivity.issues.forEach((i) => issues.push({ source: 'gmail_consent_connectivity', severity: i.severity, message: i.message }));

  if (!input.dataControls) pushMissing('data_controls', 'Data controls ops health');
  else input.dataControls.issues.forEach((i) => issues.push({ source: 'data_controls', severity: i.severity, message: i.message }));

  if (!input.gmailSyncOps) pushMissing('gmail_sync_ops', 'Gmail sync ops gate');
  else input.gmailSyncOps.issues.forEach((i) => issues.push({ source: 'gmail_sync_ops', severity: i.severity, message: i.message }));

  if (!input.smsIngestion) pushMissing('sms_ingestion', 'SMS ingestion ops health');
  else {
    input.smsIngestion.issues.forEach((msg) => issues.push({ source: 'sms_ingestion', severity: input.smsIngestion!.status === 'fail' ? 'error' : 'warning', message: msg }));
  }

  if (!input.promoLifecycle) pushMissing('promo_lifecycle', 'Promo lifecycle ops gate');
  else input.promoLifecycle.issues.forEach((i) => issues.push({ source: 'promo_lifecycle', severity: i.severity, message: i.message }));

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarn = issues.some((i) => i.severity === 'warning');
  const decision: ConsentIngestionProgramHealthReport['decision'] = hasError ? 'hold' : hasWarn ? 'rollout_limited' : 'rollout';
  const status: ConsentIngestionProgramHealthReport['status'] = decision === 'hold' ? 'fail' : decision === 'rollout_limited' ? 'warn' : 'pass';

  const recommendedActions = unique([
    ...(checks.gmailConsentConnectivity !== 'pass' ? ['Stabilize Gmail consent/connectivity before widening ingestion rollout.'] : []),
    ...(checks.smsIngestion !== 'pass' ? ['Fix SMS permission/mode/connector issues before enabling auto SMS ingestion by default.'] : []),
    ...(checks.dataControls !== 'pass' ? ['Resolve data-controls compliance issues before expanding ingestion surfaces.'] : []),
    ...(checks.promoLifecycle !== 'pass' ? ['Improve promo parsing/expiry confidence before promo-aware recommendation messaging.'] : []),
  ]);

  return { generatedAt: now.toISOString(), status, decision, checks, issues, recommendedActions };
}
