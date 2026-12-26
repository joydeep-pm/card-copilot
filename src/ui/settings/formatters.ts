/**
 * Pure display formatters and status mappers for the Settings screen.
 * Extracted from app/(tabs)/settings.tsx so they can be unit tested.
 */

import type { ThemeColors } from '@/ui/design-system/theme';
import type { DataActionStatus } from '@/hooks/useUserDataControls';
import type { ConsentControlStatus } from '@/privacy/consentCenterStatus';
import type { GmailConsentConnectivityOpsHealthReport } from '@/privacy/gmailConsentConnectivityOpsHealth';

export type ComplianceStatus = 'pass' | 'warn' | 'fail' | 'missing';
export type StatusTone = 'success' | 'warning' | 'neutral';

const CONSENT_KEY_LABELS: Record<string, string> = {
  gmail_data_access_consent: 'Gmail access',
  gmail_oauth_connector: 'Gmail connector',
  gmail_filter_policy: 'Gmail filter',
  sms_ingestion_mode: 'SMS parsing',
  android_sms_permission: 'SMS permission',
  voice_query_enabled: 'Voice query',
  share_intent_enabled: 'Share intake',
  location_suggestions_enabled: 'Location',
  data_access_controls: 'Data controls',
  user_data_export: 'Data export',
  user_data_delete: 'Data deletion',
};

export function humanizeConsentKey(key: string): string {
  return CONSENT_KEY_LABELS[key] ?? key.replace(/_/g, ' ');
}

export function formatAuditDate(date: Date | string | number): string {
  const d = typeof date === 'number' || typeof date === 'string' ? new Date(date) : date;
  if (isNaN(d.getTime())) return '';
  const diff = Date.now() - d.getTime();
  if (diff < 60_000) return 'Just now';
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86400_000) return `${Math.floor(diff / 3600_000)}h ago`;
  return d.toLocaleDateString();
}

export function dataRightsStatusLabel(status: DataActionStatus): string {
  switch (status) {
    case 'idle': return 'Idle';
    case 'running': return 'Running';
    case 'success': return 'Done';
    case 'failed': return 'Failed';
  }
}

export function dataRightsStatusDotColor(status: DataActionStatus, c: ThemeColors) {
  switch (status) {
    case 'running': return { backgroundColor: c.accent.warning };
    case 'success': return { backgroundColor: c.accent.success };
    case 'failed': return { backgroundColor: c.accent.danger };
    default: return { backgroundColor: c.text.muted };
  }
}

export function dataRightsStatusBadgeBg(status: DataActionStatus, c: ThemeColors) {
  switch (status) {
    case 'running': return { backgroundColor: c.accent.warning + '14', borderColor: c.accent.warning + '30' };
    case 'success': return { backgroundColor: c.accent.success + '14', borderColor: c.accent.success + '30' };
    case 'failed': return { backgroundColor: c.accent.danger + '14', borderColor: c.accent.danger + '30' };
    default: return { backgroundColor: c.interactive.secondaryBg, borderColor: c.border.subtle };
  }
}

export function dataRightsStatusBadgeText(status: DataActionStatus, c: ThemeColors) {
  switch (status) {
    case 'running': return { color: c.accent.warning };
    case 'success': return { color: c.accent.success };
    case 'failed': return { color: c.accent.danger };
    default: return { color: c.text.muted };
  }
}

export function consentControlStatusTone(status: ConsentControlStatus): StatusTone {
  switch (status) {
    case 'enabled': return 'success';
    case 'blocked': return 'warning';
    default: return 'neutral';
  }
}

export function consentControlStatusLabel(status: ConsentControlStatus): string {
  switch (status) {
    case 'enabled': return 'Enabled';
    case 'blocked': return 'Blocked';
    case 'disabled': return 'Disabled';
    case 'unsupported': return 'Unsupported';
  }
}

export function formatConsentLinkageReason(reason: string | null): string {
  if (!reason) return 'No blocker detected';
  return reason.replace(/_/g, ' ');
}

export function opsHealthTone(status: GmailConsentConnectivityOpsHealthReport['status']): StatusTone {
  if (status === 'pass') return 'success';
  if (status === 'warn' || status === 'fail') return 'warning';
  return 'neutral';
}

export function opsHealthLabel(status: GmailConsentConnectivityOpsHealthReport['status']): string {
  if (status === 'pass') return 'Healthy';
  if (status === 'warn') return 'Needs attention';
  if (status === 'fail') return 'Action required';
  return 'Unavailable';
}

export function complianceStatusTone(status: ComplianceStatus): StatusTone {
  if (status === 'pass') return 'success';
  if (status === 'warn' || status === 'fail') return 'warning';
  return 'neutral';
}

export function complianceStatusLabel(status: ComplianceStatus): string {
  if (status === 'pass') return 'Pass';
  if (status === 'warn') return 'Warn';
  if (status === 'fail') return 'Fail';
  return 'Missing';
}
