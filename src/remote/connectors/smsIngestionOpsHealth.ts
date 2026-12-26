import type { IngestionConnectorStatus, IngestionRunResult } from '@/remote/connectors/types';

export interface SmsIngestionOpsHealthReport {
  generatedAt: string;
  status: 'pass' | 'warn' | 'fail';
  decision: 'run' | 'run_with_caution' | 'blocked';
  mode: 'manual' | 'verified' | 'auto';
  connectorConnected: boolean;
  permissionIssue: boolean;
  latestRun: {
    created: number;
    scanned: number;
    duplicates: number;
    ambiguous: number;
    failed: number;
    skippedReason?: string;
  } | null;
  issues: string[];
  recommendedActions: string[];
}

function resolveMode(status: IngestionConnectorStatus | null | undefined, latestRun: IngestionRunResult | null | undefined): 'manual' | 'verified' | 'auto' {
  const fromIssue = status?.issue === 'mode_manual' ? 'manual' : null;
  const fromDetail = latestRun?.detail && /sms_mode:(manual|verified|auto)/.exec(latestRun.detail)?.[1];
  if (fromIssue) return fromIssue;
  if (fromDetail === 'manual' || fromDetail === 'verified' || fromDetail === 'auto') return fromDetail;
  return status?.consentGranted ? 'auto' : 'manual';
}

export function buildSmsIngestionOpsHealthReport(input: {
  connectorStatus?: IngestionConnectorStatus | null;
  latestRun?: IngestionRunResult | null;
  now?: Date;
}): SmsIngestionOpsHealthReport {
  const now = input.now ?? new Date();
  const mode = resolveMode(input.connectorStatus, input.latestRun);
  const permissionIssue = input.connectorStatus?.issue === 'permission_required';
  const connectorConnected = input.connectorStatus?.connected ?? false;
  const issues: string[] = [];

  if (!input.connectorStatus) issues.push('SMS connector status missing.');
  if (mode === 'manual') issues.push('SMS ingestion mode is manual (auto parsing disabled).');
  if (permissionIssue) issues.push('SMS permissions are required for verified/auto ingestion.');
  if (input.latestRun?.skippedReason) issues.push(`Latest SMS ingestion run skipped (${input.latestRun.skippedReason}).`);
  if ((input.latestRun?.failed ?? 0) > 0) issues.push(`Latest SMS ingestion run has failed parses (${input.latestRun?.failed}).`);

  const decision: SmsIngestionOpsHealthReport['decision'] =
    permissionIssue || input.latestRun?.skippedReason === 'permission_required'
      ? 'blocked'
      : issues.length > 0
        ? 'run_with_caution'
        : 'run';
  const status: SmsIngestionOpsHealthReport['status'] =
    decision === 'blocked' ? 'fail' : decision === 'run_with_caution' ? 'warn' : 'pass';

  return {
    generatedAt: now.toISOString(),
    status,
    decision,
    mode,
    connectorConnected,
    permissionIssue,
    latestRun: input.latestRun
      ? {
          created: input.latestRun.created,
          scanned: input.latestRun.scanned ?? 0,
          duplicates: input.latestRun.duplicates ?? 0,
          ambiguous: input.latestRun.ambiguous ?? 0,
          failed: input.latestRun.failed ?? 0,
          skippedReason: input.latestRun.skippedReason,
        }
      : null,
    issues,
    recommendedActions: [...new Set([
      ...(mode === 'manual' ? ['Switch to verified/auto mode to enable SMS parsing automation.'] : []),
      ...(permissionIssue ? ['Grant Android SMS permissions before enabling SMS auto ingestion.'] : []),
      ...((input.latestRun?.failed ?? 0) > 0 ? ['Review SMS parser failures and promote frequent patterns into parser improvements.'] : []),
    ])],
  };
}

