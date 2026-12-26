import { buildConsentIngestionRolloutPlan } from '@/analytics/consentIngestionRolloutPlanner';

describe('buildConsentIngestionRolloutPlan', () => {
  it('keeps verified sms only when sms ingestion is warn', () => {
    const plan = buildConsentIngestionRolloutPlan({
      health: {
        status: 'warn', decision: 'rollout_limited', checks: { gmailConsentConnectivity: 'pass', dataControls: 'pass', gmailSyncOps: 'pass', smsIngestion: 'warn', promoLifecycle: 'pass' },
        issues: [], recommendedActions: [], generatedAt: '',
      },
    } as any);
    expect(plan.decision).toBe('gmail_plus_verified_sms');
    expect(plan.enablements.smsAuto).toBe(false);
    expect(plan.enablements.smsVerified).toBe(true);
  });
});
