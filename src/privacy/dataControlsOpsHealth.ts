import type { ConsentCenterStatus } from '@/privacy/consentCenterStatus';
import type { UserDataExportVerificationResult } from '@/privacy/exportBundleVerification';
import type { ExportDeletionReconciliationResult } from '@/privacy/exportDeletionReconciliation';
import type { RetentionExecutionBatchPlan } from '@/privacy/retentionExecutionBatches';

export interface DataControlsOpsHealthReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  checks: {
    consentCenter: 'pass' | 'warn' | 'fail' | 'missing';
    exportVerification: 'pass' | 'warn' | 'fail' | 'missing';
    exportDeleteReconciliation: 'pass' | 'warn' | 'fail' | 'missing';
    retentionExecutionPlan: 'pass' | 'warn' | 'fail' | 'missing';
  };
  issues: { source: 'consent_center' | 'export_verification' | 'export_delete_reconciliation' | 'retention_execution'; severity: 'warning' | 'error'; message: string }[];
  recommendedActions: string[];
}

function statusFromConsentCenter(status: ConsentCenterStatus): 'pass' | 'warn' | 'fail' {
  const gmailBad = status.gmailDataAccess.status === 'blocked' && status.gmailDataAccess.effective === false;
  const smsBad = status.smsIngestion.mode !== 'manual' && status.smsIngestion.status === 'blocked';
  return gmailBad || smsBad ? 'warn' : 'pass';
}

export function buildDataControlsOpsHealthReport(input: {
  consentCenter?: ConsentCenterStatus | null;
  exportVerification?: UserDataExportVerificationResult | null;
  exportDeleteReconciliation?: ExportDeletionReconciliationResult | null;
  retentionExecutionPlan?: RetentionExecutionBatchPlan | null;
  now?: Date;
}): DataControlsOpsHealthReport {
  const now = input.now ?? new Date();
  const checks: DataControlsOpsHealthReport['checks'] = {
    consentCenter: input.consentCenter ? statusFromConsentCenter(input.consentCenter) : 'missing',
    exportVerification: input.exportVerification?.status ?? 'missing',
    exportDeleteReconciliation: input.exportDeleteReconciliation?.status ?? 'missing',
    retentionExecutionPlan: !input.retentionExecutionPlan
      ? 'missing'
      : input.retentionExecutionPlan.warnings.length > 0
        ? 'warn'
        : 'pass',
  };
  const issues: DataControlsOpsHealthReport['issues'] = [];

  if (!input.consentCenter) {
    issues.push({ source: 'consent_center', severity: 'warning', message: 'Consent center status snapshot missing.' });
  } else {
    if (input.consentCenter.gmailDataAccess.status === 'blocked') {
      issues.push({ source: 'consent_center', severity: 'warning', message: `Gmail data access blocked (${input.consentCenter.gmailDataAccess.reason ?? 'unknown'}).` });
    }
    if (input.consentCenter.smsIngestion.status === 'blocked') {
      issues.push({ source: 'consent_center', severity: 'warning', message: `SMS ingestion blocked (${input.consentCenter.smsIngestion.reason ?? 'unknown'}).` });
    }
  }

  if (!input.exportVerification) {
    issues.push({ source: 'export_verification', severity: 'warning', message: 'Export verification report missing.' });
  } else {
    for (const issue of input.exportVerification.issues) {
      issues.push({ source: 'export_verification', severity: issue.severity, message: issue.message });
    }
  }

  if (!input.exportDeleteReconciliation) {
    issues.push({ source: 'export_delete_reconciliation', severity: 'warning', message: 'Export/delete reconciliation report missing.' });
  } else {
    for (const issue of input.exportDeleteReconciliation.issues) {
      issues.push({ source: 'export_delete_reconciliation', severity: issue.severity, message: issue.message });
    }
  }

  if (!input.retentionExecutionPlan) {
    issues.push({ source: 'retention_execution', severity: 'warning', message: 'Retention execution batch plan missing.' });
  } else {
    for (const warning of input.retentionExecutionPlan.warnings) {
      issues.push({ source: 'retention_execution', severity: 'warning', message: warning });
    }
  }

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarn = issues.some((i) => i.severity === 'warning');
  const status: DataControlsOpsHealthReport['status'] = hasError ? 'fail' : hasWarn ? 'warn' : 'pass';

  const recommendedActions = [...new Set([
    ...issues.filter((i) => i.severity === 'error').map((i) => `Resolve ${i.source.replaceAll('_', ' ')} error before compliance export/delete rollout.`),
    ...(input.retentionExecutionPlan && input.retentionExecutionPlan.warnings.length > 0
      ? ['Run additional retention execution batches to clear deferred delete actions.']
      : []),
  ])];

  return { generatedAt: now.toISOString(), status, checks, issues, recommendedActions };
}
