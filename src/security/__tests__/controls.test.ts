import { buildSecurityControlsReport } from '@/security/controls';

describe('security/controls', () => {
  const envSnapshot = {
    web: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
    ios: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
    android: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID,
  };

  afterEach(() => {
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = envSnapshot.web;
    process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID = envSnapshot.ios;
    process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID = envSnapshot.android;
  });

  it('flags client-side service role as hardening required', () => {
    const report = buildSecurityControlsReport({
      googleAuthConfigured: true,
      supabaseUrl: 'https://example.supabase.co',
      supabasePublishableKey: 'sb_publishable_x',
      supabaseSecretKey: 'sb_secret_x',
    });

    expect(report.secretSeparation.supabaseServiceRolePresentClientSide).toBe(true);
    expect(report.overallStatus).toBe('hardening_required');
  });

  it('reports baseline present when only publishable config is present', () => {
    const report = buildSecurityControlsReport({
      googleAuthConfigured: true,
      supabaseUrl: 'https://example.supabase.co',
      supabasePublishableKey: 'sb_publishable_x',
      supabaseSecretKey: '',
    });

    expect(report.secretSeparation.clientUsesPublishableKeyOnly).toBe(true);
    expect(report.overallStatus).toBe('baseline_present');
  });

  it('treats android client id as valid oauth configuration signal', () => {
    delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
    delete process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
    process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID = 'android-client-id.apps.googleusercontent.com';

    const report = buildSecurityControlsReport({
      supabaseUrl: 'https://example.supabase.co',
      supabasePublishableKey: 'sb_publishable_x',
      supabaseSecretKey: '',
    });

    expect(report.oauth.googleAuthConfigured).toBe(true);
    expect(report.overallStatus).toBe('baseline_present');
  });
});
