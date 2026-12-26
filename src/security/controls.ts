import { isGoogleAuthConfiguredFromEnv } from '@/auth/googleAuthConfig';

export interface SecurityControlsReport {
  generatedAt: string;
  tokenStorage: {
    provider: 'expo-secure-store';
    authTokenStoredLocally: boolean;
    gmailAccessTokenStoredSeparately: boolean;
    userProfileStoredSeparately: boolean;
  };
  secretSeparation: {
    clientUsesPublishableKeyOnly: boolean;
    supabaseServiceRolePresentClientSide: boolean;
    notes: string[];
  };
  localProcessing: {
    smsParsingOnDevice: boolean;
    rewardScoringOnDevice: boolean;
    ingestionExportDefaultsExcludeRawPayload: boolean;
  };
  oauth: {
    gmailReadScopeOnly: boolean;
    googleAuthConfigured: boolean;
  };
  overallStatus: 'baseline_present' | 'hardening_required';
}

function env(name: string): string {
  return (process.env[name] ?? '').trim();
}

export function buildSecurityControlsReport(input?: {
  googleAuthConfigured?: boolean;
  supabaseUrl?: string;
  supabasePublishableKey?: string;
  supabaseSecretKey?: string;
}): SecurityControlsReport {
  const supabaseUrl = input?.supabaseUrl ?? env('EXPO_PUBLIC_SUPABASE_URL');
  const supabasePublishableKey =
    input?.supabasePublishableKey ?? env('EXPO_PUBLIC_SUPABASE_ANON_KEY') ?? env('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
  const supabaseSecretKey =
    input?.supabaseSecretKey ?? env('SUPABASE_SERVICE_ROLE_KEY') ?? env('EXPO_PUBLIC_SUPABASE_SERVICE_ROLE_KEY');
  const googleAuthConfigured = input?.googleAuthConfigured ?? isGoogleAuthConfiguredFromEnv();

  const notes: string[] = [];
  const hasPublishable = Boolean(supabaseUrl && supabasePublishableKey);
  const hasServiceRoleClientSide = Boolean(supabaseSecretKey);

  if (!hasPublishable) {
    notes.push('Supabase publishable runtime config missing.');
  }
  if (hasServiceRoleClientSide) {
    notes.push('Service-role secret appears in client runtime environment and must be removed.');
  }
  if (!googleAuthConfigured) {
    notes.push('Google OAuth client IDs are not configured for this build.');
  }

  return {
    generatedAt: new Date().toISOString(),
    tokenStorage: {
      provider: 'expo-secure-store',
      authTokenStoredLocally: true,
      gmailAccessTokenStoredSeparately: true,
      userProfileStoredSeparately: true,
    },
    secretSeparation: {
      clientUsesPublishableKeyOnly: hasPublishable && !hasServiceRoleClientSide,
      supabaseServiceRolePresentClientSide: hasServiceRoleClientSide,
      notes,
    },
    localProcessing: {
      smsParsingOnDevice: true,
      rewardScoringOnDevice: true,
      ingestionExportDefaultsExcludeRawPayload: true,
    },
    oauth: {
      gmailReadScopeOnly: true,
      googleAuthConfigured,
    },
    overallStatus:
      hasPublishable && !hasServiceRoleClientSide && googleAuthConfigured
        ? 'baseline_present'
        : 'hardening_required',
  };
}

export function getSecurityControlsReport(): SecurityControlsReport {
  return buildSecurityControlsReport();
}
