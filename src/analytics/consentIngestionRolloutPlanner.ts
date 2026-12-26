import type { ConsentIngestionProgramHealthReport } from '@/analytics/consentIngestionProgramHealth';

export interface ConsentIngestionRolloutPlan {
  generatedAt: string;
  decision: 'hold' | 'gmail_only' | 'gmail_plus_verified_sms' | 'full_rollout';
  enablements: { gmail: boolean; smsManual: boolean; smsVerified: boolean; smsAuto: boolean; promoAware: boolean };
  blockers: string[];
  actionItems: string[];
}

function unique(values: string[]): string[] { return [...new Set(values.filter(Boolean))]; }

export function buildConsentIngestionRolloutPlan(input: { health: ConsentIngestionProgramHealthReport; now?: Date }): ConsentIngestionRolloutPlan {
  const now = input.now ?? new Date();
  const blockers = input.health.issues.filter((i) => i.severity === 'error').map((i) => `${i.source}: ${i.message}`);

  let decision: ConsentIngestionRolloutPlan['decision'] = 'full_rollout';
  if (input.health.decision === 'hold') decision = 'hold';
  else if (input.health.checks.smsIngestion !== 'pass') decision = 'gmail_plus_verified_sms';
  else if (input.health.checks.gmailConsentConnectivity !== 'pass' || input.health.checks.gmailSyncOps !== 'pass') decision = 'gmail_only';

  const enablements = {
    gmail: decision !== 'hold',
    smsManual: decision !== 'hold',
    smsVerified: decision === 'gmail_plus_verified_sms' || decision === 'full_rollout',
    smsAuto: decision === 'full_rollout',
    promoAware: input.health.checks.promoLifecycle === 'pass' && input.health.checks.dataControls !== 'fail',
  };

  const actionItems = unique([
    ...input.health.recommendedActions,
    ...(decision === 'gmail_only' ? ['Keep SMS ingestion in manual mode until SMS ops health reaches pass.'] : []),
    ...(decision === 'gmail_plus_verified_sms' ? ['Enable verified SMS mode only; keep auto SMS rollout disabled pending connector stability.'] : []),
    ...(decision === 'full_rollout' ? ['Roll out Gmail + SMS auto ingestion behind consent center with monitoring alerts enabled.'] : []),
  ]);

  return { generatedAt: now.toISOString(), decision, enablements, blockers, actionItems };
}
