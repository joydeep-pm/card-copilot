export interface OnboardingConsentRuntimePromptContext {
  id: 'voice_query' | 'share_receipt' | 'sms_parser_review';
  title: string;
  triggerHint: string;
  fallbackHint: string;
  settingsRoute: string;
  source: string;
}

export interface OnboardingConsentRuntimePromptPlan {
  generatedAt: string;
  status: 'pass' | 'warn';
  prompts: OnboardingConsentRuntimePromptContext[];
  issues: string[];
  recommendedActions: string[];
}

interface RuntimeAvailabilityInput {
  voiceRuntimeAvailable?: boolean;
  shareRuntimeAvailable?: boolean;
  smsRuntimeAvailable?: boolean;
  now?: Date;
}

const DATA_ACCESS_ROUTE = '/(tabs)/settings?section=data_access';

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function buildOnboardingConsentRuntimePromptPlan(
  input: RuntimeAvailabilityInput = {}
): OnboardingConsentRuntimePromptPlan {
  const now = input.now ?? new Date();

  const prompts: OnboardingConsentRuntimePromptContext[] = [
    {
      id: 'voice_query',
      title: 'Voice merchant search',
      triggerHint: 'When you tap the mic on Search, we ask for voice permission only if needed.',
      fallbackHint: 'If denied, we switch to manual typing and link Data Access in Settings.',
      settingsRoute: `${DATA_ACCESS_ROUTE}&source=onboarding_tutorial_voice_query`,
      source: 'onboarding_tutorial_voice_query',
    },
    {
      id: 'share_receipt',
      title: 'Share receipt intake',
      triggerHint: 'When you share a receipt or offer into Card Co-Pilot, we ask for share parsing consent contextually.',
      fallbackHint: 'If parsing is disabled, we keep manual search available and route to Data Access controls.',
      settingsRoute: `${DATA_ACCESS_ROUTE}&source=onboarding_tutorial_share_intake`,
      source: 'onboarding_tutorial_share_intake',
    },
    {
      id: 'sms_parser_review',
      title: 'SMS parser assist',
      triggerHint: 'When SMS-assisted verification is enabled, we prompt for SMS permission for that mode only.',
      fallbackHint: 'If SMS permission is unavailable, we keep manual mode and point to Data Access setup.',
      settingsRoute: `${DATA_ACCESS_ROUTE}&source=onboarding_tutorial_sms_assist`,
      source: 'onboarding_tutorial_sms_assist',
    },
  ];

  const issues = unique([
    ...(input.voiceRuntimeAvailable === false ? ['Voice runtime bridge unavailable in this build.'] : []),
    ...(input.shareRuntimeAvailable === false ? ['Share-intake runtime bridge unavailable in this build.'] : []),
    ...(input.smsRuntimeAvailable === false ? ['SMS runtime bridge unavailable in this build.'] : []),
  ]);

  const recommendedActions = unique([
    ...(issues.length > 0
      ? ['Keep contextual fallback routing to Settings Data Access until all runtime bridges are available.']
      : []),
    ...(input.smsRuntimeAvailable === false
      ? ['Keep SMS ingestion in manual mode until runtime permission bridge coverage is restored.']
      : []),
  ]);

  return {
    generatedAt: now.toISOString(),
    status: issues.length > 0 ? 'warn' : 'pass',
    prompts,
    issues,
    recommendedActions,
  };
}
