import { buildSecurityControlsReport } from '@/security/controls';
import { buildSecurityPostureScorecard } from '@/security/posture';

describe('security/posture', () => {
  it('flags exposed service-role key as critical', () => {
    const report = buildSecurityControlsReport({
      googleAuthConfigured: true,
      supabaseUrl: 'https://example.supabase.co',
      supabasePublishableKey: 'sb_publishable_x',
      supabaseSecretKey: 'sb_secret_x',
    });

    const scorecard = buildSecurityPostureScorecard(report);
    expect(scorecard.status).toBe('critical');
    expect(scorecard.score).toBeLessThan(70);
    expect(scorecard.findings.some((f) => f.key === 'client_service_role_exposed')).toBe(true);
  });

  it('returns healthy posture when baseline controls are present', () => {
    const report = buildSecurityControlsReport({
      googleAuthConfigured: true,
      supabaseUrl: 'https://example.supabase.co',
      supabasePublishableKey: 'sb_publishable_x',
      supabaseSecretKey: '',
    });

    const scorecard = buildSecurityPostureScorecard(report);
    expect(scorecard.status).toBe('healthy');
    expect(scorecard.score).toBe(100);
    expect(scorecard.findings).toHaveLength(0);
  });
});

