import type { SecurityPostureScorecard } from '@/security/posture';

export type SecurityEnforcementSurface =
  | 'gmail_connect'
  | 'gmail_sync'
  | 'sms_auto_mode'
  | 'export_raw_payloads'
  | 'release_candidate';

export interface SecurityEnforcementDecision {
  surface: SecurityEnforcementSurface;
  allowed: boolean;
  severity: 'info' | 'warning' | 'critical';
  reasons: string[];
  requiredActions: string[];
}

function hasFinding(scorecard: SecurityPostureScorecard, key: string): boolean {
  return scorecard.findings.some((finding) => finding.key === key);
}

export function buildSecurityEnforcementDecision(
  surface: SecurityEnforcementSurface,
  scorecard: SecurityPostureScorecard
): SecurityEnforcementDecision {
  const reasons: string[] = [];
  const requiredActions: string[] = [];
  let allowed = true;
  let severity: SecurityEnforcementDecision['severity'] = 'info';

  const block = (reason: string, action: string) => {
    allowed = false;
    reasons.push(reason);
    requiredActions.push(action);
    severity = 'critical';
  };
  const warn = (reason: string, action?: string) => {
    reasons.push(reason);
    if (action) requiredActions.push(action);
    if (severity === 'info') severity = 'warning';
  };

  if (hasFinding(scorecard, 'client_service_role_exposed')) {
    block('Service-role secret appears client-side.', 'Remove service-role keys from client runtime.');
  }

  if (surface === 'gmail_connect' || surface === 'gmail_sync') {
    if (hasFinding(scorecard, 'gmail_scope_broader_than_read')) {
      block('Gmail OAuth scopes exceed read-only minimum.', 'Restrict Gmail OAuth scopes to read-only.');
    }
    if (hasFinding(scorecard, 'google_oauth_not_configured')) {
      block('Google OAuth is not configured.', 'Configure Google OAuth client IDs.');
    }
    if (hasFinding(scorecard, 'publishable_config_incomplete')) {
      warn('Publishable backend configuration incomplete may break OAuth/connectivity.', 'Set publishable backend runtime config.');
    }
  }

  if (surface === 'sms_auto_mode' && scorecard.status !== 'critical' && hasFinding(scorecard, 'local_processing_disabled')) {
    block('Local processing guarantees are incomplete for SMS auto mode.', 'Restore on-device SMS parsing and reward scoring guarantees.');
  }

  if (surface === 'export_raw_payloads' && hasFinding(scorecard, 'raw_payload_export_default')) {
    block('Raw payload exports are not opt-in by default.', 'Require explicit opt-in for raw payload export.');
  }

  if (surface === 'release_candidate' && scorecard.status === 'critical') {
    block('Security posture is critical.', 'Resolve critical posture findings before release.');
  } else if (surface === 'release_candidate' && scorecard.status === 'needs_attention') {
    warn('Security posture needs attention before release sign-off.', 'Review and triage outstanding posture findings.');
  }

  if (reasons.length === 0) {
    reasons.push('No blocking security posture findings for this surface.');
  }

  return {
    surface,
    allowed,
    severity,
    reasons,
    requiredActions: [...new Set(requiredActions)],
  };
}

