import { useEffect, useRef, useState, useMemo } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { LockKey } from 'phosphor-react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useOnboardingStore } from '@/onboarding/store';
import { useAuthStore } from '@/auth/store';
import { ScalePressable } from '@/ui/design-system/pressables';
import { useColors } from '@/ui/design-system/ThemeProvider';
import type { ThemeColors } from '@/ui/design-system/theme';
import { PRIMARY_ACTION_GRADIENT } from '@/ui/design-system/gradients';
import { MOTION_LANGUAGE } from '@/ui/motion/language';
import { useReducedMotion, withMotionStagger } from '@/ui/motion/reducedMotion';
import { triggerMotionHaptic } from '@/ui/motion/haptics';
import { trackAnalyticsEvent } from '@/analytics/events';
import { ScreenFocusMotion } from '@/ui/components/motion/ScreenFocusMotion';
import { buildOnboardingConsentRuntimePromptPlan } from '@/onboarding/consentRuntimePrompts';

const ONBOARDING_DATA_ACCESS_ROUTE = '/(tabs)/settings?section=data_access&source=onboarding_tutorial';

export default function TutorialScreen() {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const { completeOnboarding } = useOnboardingStore();
  const colors = useColors();
  const s = useMemo(() => createStyles(colors), [colors]);
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const [footerHeight, setFooterHeight] = useState(140);
  const stepViewTrackedRef = useRef(false);
  const runtimePromptPlan = useMemo(
    () => buildOnboardingConsentRuntimePromptPlan(),
    []
  );

  useEffect(() => {
    if (stepViewTrackedRef.current) return;
    stepViewTrackedRef.current = true;
    trackAnalyticsEvent('onboarding_step_viewed', {
      step: 3,
      screen: 'tutorial',
    });
  }, []);

  const finishOnboarding = (
    completionSource: string,
    destination: string
  ) => {
    trackAnalyticsEvent('onboarding_completed', { completionSource });
    completeOnboarding(user?.id);
    router.replace(destination as never);
  };

  const handleEnableSmartTracking = () => {
    triggerMotionHaptic('selection');
    trackAnalyticsEvent('onboarding_consent_preference_updated', { action: 'enable' });
    trackAnalyticsEvent('onboarding_step_cta_clicked', {
      step: 3,
      screen: 'tutorial',
      action: 'enable_smart_tracking',
    });
    finishOnboarding('tutorial_enable_smart_tracking', ONBOARDING_DATA_ACCESS_ROUTE);
  };

  const handleDeferSmartTracking = () => {
    triggerMotionHaptic('selection');
    trackAnalyticsEvent('onboarding_consent_preference_updated', { action: 'skip' });
    trackAnalyticsEvent('onboarding_permission_deferred_acknowledged', {
      step: 3,
      screen: 'tutorial',
      destination: 'settings_data_access',
    });
    trackAnalyticsEvent('onboarding_step_cta_clicked', {
      step: 3,
      screen: 'tutorial',
      action: 'defer_smart_tracking',
    });
    finishOnboarding('tutorial_defer_smart_tracking', '/(tabs)');
  };

  return (
    <ScreenFocusMotion>
      <SafeAreaView style={s.container} edges={['top']}>
        {/* Header */}
        <View style={s.header}>
          <Text style={s.title}>{"Enable\nSmart tracking"}</Text>
          <Text style={s.subtitle}>
            Let Card Co-Pilot read transaction emails or SMS to track milestones automatically. Everything stays on your device — revoke anytime in Settings.
          </Text>
        </View>

        {/* Content */}
        <ScrollView
          style={s.content}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: footerHeight + 20 }}
        >
          <Animated.View
            entering={FadeInUp
              .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
              .easing(MOTION_LANGUAGE.easings.standard)}
            style={s.heroIconWrap}
          >
            <View style={s.heroGlow} />
            <LockKey size={56} color={colors.accent.primary} weight="duotone" />
          </Animated.View>

          <Animated.View
            entering={FadeInUp
              .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
              .delay(withMotionStagger(1, 80, reducedMotion))
              .easing(MOTION_LANGUAGE.easings.standard)}
            style={s.runtimePromptSection}
          >
            <Text style={s.runtimePromptTitle}>Where prompts appear later</Text>
            {runtimePromptPlan.prompts.map((prompt) => (
              <ScalePressable
                key={prompt.id}
                onPress={() => {
                  triggerMotionHaptic('selection');
                  trackAnalyticsEvent('onboarding_runtime_prompt_context_viewed', {
                    step: 3,
                    screen: 'tutorial',
                    promptId: prompt.id,
                    source: prompt.source,
                    settingsRoute: prompt.settingsRoute,
                  });
                }}
                style={s.runtimePromptCard}
                hapticStyle="light"
                scaleValue={0.99}
              >
                <Text style={s.runtimePromptCardTitle}>{prompt.title}</Text>
                <Text style={s.runtimePromptCardBody}>{prompt.triggerHint}</Text>
                <Text style={s.runtimePromptCardFallback}>{prompt.fallbackHint}</Text>
              </ScalePressable>
            ))}
          </Animated.View>
        </ScrollView>

        {/* Footer */}
        <Animated.View
          entering={FadeInUp
            .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
            .delay(withMotionStagger(2, 80, reducedMotion))
            .easing(MOTION_LANGUAGE.easings.standard)}
          onLayout={(event) => setFooterHeight(event.nativeEvent.layout.height)}
          style={[s.footer, { paddingBottom: insets.bottom + 12 }]}
        >
          <LinearGradient
            colors={PRIMARY_ACTION_GRADIENT.colors}
            locations={PRIMARY_ACTION_GRADIENT.locations}
            start={PRIMARY_ACTION_GRADIENT.start}
            end={PRIMARY_ACTION_GRADIENT.end}
            style={s.footerTopRule}
          />
          <ScalePressable
            onPress={handleEnableSmartTracking}
            style={s.ctaButton}
            hapticStyle="medium"
            scaleValue={0.98}
            accessibilityRole="button"
            accessibilityLabel="Enable smart tracking"
          >
            <LinearGradient
              colors={PRIMARY_ACTION_GRADIENT.colors}
              locations={PRIMARY_ACTION_GRADIENT.locations}
              start={PRIMARY_ACTION_GRADIENT.start}
              end={PRIMARY_ACTION_GRADIENT.end}
              style={s.ctaGradient}
            >
              <Text style={s.ctaText}>Try smart tracking</Text>
            </LinearGradient>
          </ScalePressable>

          <ScalePressable
            onPress={handleDeferSmartTracking}
            style={s.secondaryCtaButton}
            hapticStyle="none"
            scaleValue={0.99}
            accessibilityRole="button"
          >
            <Text style={s.secondaryCtaText}>Not now — enable in Settings</Text>
          </ScalePressable>
        </Animated.View>
      </SafeAreaView>
    </ScreenFocusMotion>
  );
}

function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: c.bg.primary },
    header: {
      position: 'relative',
      overflow: 'hidden',
      paddingTop: 16,
      paddingHorizontal: 24,
      paddingBottom: 24,
    },
    stepBadge: {
      backgroundColor: c.bg.elevated,
      borderWidth: 1,
      borderColor: c.border.subtle,
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 5,
      alignSelf: 'flex-start',
      marginBottom: 20,
    },
    stepBadgeText: { fontSize: 10, fontFamily: 'Satoshi-Bold', color: c.text.muted, letterSpacing: 0.8 },
    title: { fontSize: 32, fontFamily: 'Satoshi-Black', color: c.text.primary, letterSpacing: -0.4, lineHeight: 38, marginBottom: 8 },
    subtitle: { fontSize: 15, fontFamily: 'Satoshi-Regular', color: c.text.muted, lineHeight: 22 },
    content: { flex: 1, paddingHorizontal: 24 },
    heroIconWrap: {
      alignItems: 'center',
      justifyContent: 'center',
      marginVertical: 40,
    },
    heroGlow: {
      position: 'absolute',
      width: 120,
      height: 120,
      borderRadius: 60,
      backgroundColor: c.accent.primary + '25',
      shadowColor: c.accent.primary,
      shadowRadius: 50,
      shadowOpacity: 0.5,
    },
    runtimePromptSection: {
      marginTop: 8,
      marginBottom: 8,
    },
    runtimePromptTitle: {
      fontSize: 12,
      fontFamily: 'Satoshi-Bold',
      color: c.text.secondary,
      textTransform: 'uppercase',
      letterSpacing: 0.35,
      marginBottom: 10,
    },
    runtimePromptCard: {
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border.subtle,
      backgroundColor: c.surface.card,
      paddingHorizontal: 14,
      paddingVertical: 12,
      marginBottom: 10,
    },
    runtimePromptCardTitle: {
      fontSize: 14,
      fontFamily: 'Satoshi-Bold',
      color: c.text.primary,
      marginBottom: 4,
    },
    runtimePromptCardBody: {
      fontSize: 12,
      fontFamily: 'Satoshi-Regular',
      color: c.text.secondary,
      lineHeight: 18,
    },
    runtimePromptCardFallback: {
      fontSize: 12,
      fontFamily: 'Satoshi-Medium',
      color: c.accent.primary,
      lineHeight: 18,
      marginTop: 4,
    },
    footer: {
      position: 'relative',
      overflow: 'hidden',
      paddingHorizontal: 24,
      paddingBottom: 24,
      paddingTop: 16,
      backgroundColor: c.bg.primary,
      borderTopWidth: 1,
      borderTopColor: c.border.subtle,
    },
    footerTopRule: {
      position: 'absolute',
      left: 0,
      right: 0,
      top: 0,
      height: 2,
      opacity: 0.42,
    },
    ctaButton: {
      height: 56,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border.subtle,
      overflow: 'hidden',
      shadowColor: '#0B1220',
      shadowOpacity: 0.11,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 8 },
      elevation: 2,
    },
    ctaGradient: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
    },
    ctaText: { fontSize: 15, fontFamily: 'Satoshi-Bold', color: c.text.inverse },
    secondaryCtaButton: {
      height: 48,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 8,
    },
    secondaryCtaText: { fontSize: 14, fontFamily: 'Satoshi-Medium', color: c.text.secondary },
  });
}
