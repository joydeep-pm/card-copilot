import type { UserIngestedDataDeleteResult } from '@/db/operations/userDataControls';
import type { UserDataExportManifest } from '@/privacy/exportBundleVerification';

export interface ExportDeletionReconciliationIssue {
  key:
    | 'user_mismatch'
    | 'dry_run_used_for_reconciliation'
    | 'pre_delete_mismatch'
    | 'residual_data_present'
    | 'post_delete_growth_detected';
  severity: 'warning' | 'error';
  message: string;
}

export interface ExportDeletionReconciliationResult {
  status: 'pass' | 'warn' | 'fail';
  valid: boolean;
  deletedCounts: {
    ingestionEvents: number;
    consentAuditEvents: number;
    preferences: number;
  };
  residualCounts: {
    ingestionEvents: number;
    consentAuditEvents: number;
    preferences: number;
  };
  issues: ExportDeletionReconciliationIssue[];
}

export function reconcileExportManifestWithDeleteResult(input: {
  beforeExport: UserDataExportManifest;
  deleteResult: UserIngestedDataDeleteResult;
  afterExport?: UserDataExportManifest | null;
}): ExportDeletionReconciliationResult {
  const { beforeExport, deleteResult, afterExport = null } = input;
  const issues: ExportDeletionReconciliationIssue[] = [];

  if (beforeExport.userId !== deleteResult.userId || (afterExport && afterExport.userId !== deleteResult.userId)) {
    issues.push({
      key: 'user_mismatch',
      severity: 'error',
      message: 'Export/delete reconciliation inputs reference different users.',
    });
  }

  if (deleteResult.dryRun) {
    issues.push({
      key: 'dry_run_used_for_reconciliation',
      severity: 'warning',
      message: 'Delete result is a dry run; residual counts were not actually removed.',
    });
  }

  if (
    beforeExport.counts.ingestionEvents !== deleteResult.deleted.ingestionEvents ||
    beforeExport.counts.consentAuditEvents !== deleteResult.deleted.consentAuditEvents ||
    beforeExport.counts.preferences !== deleteResult.deleted.preferences
  ) {
    issues.push({
      key: 'pre_delete_mismatch',
      severity: deleteResult.dryRun ? 'warning' : 'error',
      message: 'Delete result counts do not match pre-delete export manifest counts.',
    });
  }

  const residualCounts = afterExport
    ? { ...afterExport.counts }
    : {
        ingestionEvents: 0,
        consentAuditEvents: 0,
        preferences: 0,
      };

  if (afterExport && !deleteResult.dryRun) {
    if (
      residualCounts.ingestionEvents > 0 ||
      residualCounts.consentAuditEvents > 0 ||
      residualCounts.preferences > 0
    ) {
      issues.push({
        key: 'residual_data_present',
        severity: 'warning',
        message: 'Post-delete export still contains residual ingested/consent/preference data.',
      });
    }
    if (
      residualCounts.ingestionEvents > beforeExport.counts.ingestionEvents ||
      residualCounts.consentAuditEvents > beforeExport.counts.consentAuditEvents ||
      residualCounts.preferences > beforeExport.counts.preferences
    ) {
      issues.push({
        key: 'post_delete_growth_detected',
        severity: 'error',
        message: 'Post-delete export contains more records than the pre-delete export.',
      });
    }
  }

  const status =
    issues.some((issue) => issue.severity === 'error')
      ? 'fail'
      : issues.length > 0
        ? 'warn'
        : 'pass';

  return {
    status,
    valid: status !== 'fail',
    deletedCounts: { ...deleteResult.deleted },
    residualCounts,
    issues,
  };
}

