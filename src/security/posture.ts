import type { SecurityControlsReport } from '@/security/controls';

export type SecurityPostureSeverity = 'info' | 'warning' | 'critical';

export interface SecurityPostureFinding {
  key: string;
  severity: SecurityPostureSeverity;
  title: string;
  rationale: string;
  remediation: string;
}

export interface SecurityPostureScorecard {
  generatedAt: string;
  score: number; // 0..100
  status: 'healthy' | 'needs_attention' | 'critical';
  findings: SecurityPostureFinding[];
}

function clampScore(score: number): number {
  if (!Number.isFinite(score)) return 0;
  if (score <= 0) return 0;
  if (score >= 100) return 100;
  return Math.round(score);
}

export function buildSecurityPostureScorecard(report: SecurityControlsReport): SecurityPostureScorecard {
  const findings: SecurityPostureFinding[] = [];
  let score = 100;

  if (report.secretSeparation.supabaseServiceRolePresentClientSide) {
    findings.push({
      key: 'client_service_role_exposed',
      severity: 'critical',
      title: 'Service-role secret exposed to client runtime',
      rationale: 'A service-role key in the app runtime breaks key separation and creates high-impact compromise risk.',
      remediation: 'Remove service-role env vars from client builds; keep only publishable keys in app runtime.',
    });
    score -= 45;
  }

  if (!report.secretSeparation.clientUsesPublishableKeyOnly) {
    findings.push({
      key: 'publishable_config_incomplete',
      severity: 'warning',
      title: 'Publishable backend configuration incomplete',
      rationale: 'Missing publishable config can trigger insecure overrides or broken auth/connectivity fallbacks.',
      remediation: 'Set `EXPO_PUBLIC_SUPABASE_URL` and publishable/anon key in runtime config.',
    });
    score -= 18;
  }

  if (!report.oauth.googleAuthConfigured) {
    findings.push({
      key: 'google_oauth_not_configured',
      severity: 'warning',
      title: 'Google OAuth client IDs not configured',
      rationale: 'Gmail consent/connect flows cannot be validated or safely enabled without explicit OAuth client config.',
      remediation: 'Configure platform-specific Google OAuth client IDs and verify scopes per environment.',
    });
    score -= 15;
  }

  if (!report.oauth.gmailReadScopeOnly) {
    findings.push({
      key: 'gmail_scope_broader_than_read',
      severity: 'critical',
      title: 'Gmail scopes exceed read-only minimum',
      rationale: 'Broader Gmail scopes increase privacy/compliance risk and violate least-privilege guardrails.',
      remediation: 'Restrict OAuth scope set to the minimum read-only scope required for ingestion.',
    });
    score -= 25;
  }

  if (!report.localProcessing.smsParsingOnDevice || !report.localProcessing.rewardScoringOnDevice) {
    findings.push({
      key: 'local_processing_disabled',
      severity: 'warning',
      title: 'Local processing guarantees are incomplete',
      rationale: 'Moving parsing/scoring off-device weakens privacy positioning and user trust claims.',
      remediation: 'Preserve on-device parsing and scoring for default paths; document any exceptions explicitly.',
    });
    score -= 12;
  }

  if (!report.localProcessing.ingestionExportDefaultsExcludeRawPayload) {
    findings.push({
      key: 'raw_payload_export_default',
      severity: 'warning',
      title: 'Exports include raw payloads by default',
      rationale: 'Defaulting to raw payloads expands data exposure and slows compliance workflows.',
      remediation: 'Keep raw payloads excluded by default and require explicit opt-in for debug exports.',
    });
    score -= 10;
  }

  const finalScore = clampScore(score);
  const status =
    findings.some((f) => f.severity === 'critical') || finalScore < 50
      ? 'critical'
      : finalScore < 80
        ? 'needs_attention'
        : 'healthy';

  return {
    generatedAt: report.generatedAt,
    score: finalScore,
    status,
    findings,
  };
}

