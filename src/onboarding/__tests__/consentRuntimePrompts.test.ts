import { buildOnboardingConsentRuntimePromptPlan } from '@/onboarding/consentRuntimePrompts';

describe('onboarding/consentRuntimePrompts', () => {
  it('returns contextual prompt routes for onboarding surfaces', () => {
    const plan = buildOnboardingConsentRuntimePromptPlan({ now: new Date('2026-02-28T10:00:00Z') });

    expect(plan.status).toBe('pass');
    expect(plan.prompts).toHaveLength(3);
    expect(plan.prompts[0].settingsRoute).toContain('section=data_access');
    expect(plan.prompts[0].settingsRoute).toContain('source=onboarding_tutorial_voice_query');
  });

  it('warns when runtime bridges are unavailable', () => {
    const plan = buildOnboardingConsentRuntimePromptPlan({
      voiceRuntimeAvailable: false,
      shareRuntimeAvailable: false,
      smsRuntimeAvailable: true,
    });

    expect(plan.status).toBe('warn');
    expect(plan.issues).toEqual(
      expect.arrayContaining([
        'Voice runtime bridge unavailable in this build.',
        'Share-intake runtime bridge unavailable in this build.',
      ])
    );
    expect(plan.recommendedActions.some((action) => action.includes('fallback routing'))).toBe(true);
  });
});
